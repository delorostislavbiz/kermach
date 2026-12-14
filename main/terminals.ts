// The project windows' terminals: the Claude, Codex and Terminal tabs. The terminals themselves live in the daemon, and the window only shows them.
// A window connects to terminals by number (sid). Each window has its own "sid to disconnect" table; it is also used to pick the window
// for a terminal's output and for its exit. When a window closes, all its terminals are disconnected, and the terminals themselves keep working.
// The order of tabs and their description are in tabs\<project number>.json (main\tabs.js).
// A tab from the file without a live terminal (the computer was rebooted, or the daemon was stopped) is started again when the window opens:
// Claude gets claude --resume <conversation number>; if the conversation is not on disk, a new conversation with a line in the tab (t165).
// Codex gets codex resume <conversation number> (codexSessionId from SessionStart), and without a number, afresh; Terminal starts afresh in the project folder. A system agent (agent:<id>, t183) also starts afresh, without continuing a conversation;
// if it was turned off or removed from the system, the tab stays finished with a line saying why.
// Important: a project has one window (project-window.js), and this condition holds the whole scheme together. The daemon keeps one subscription per
// "client and terminal" pair (the subscribers of a terminal are kept by its screen, daemon/next/infra/Screen.ts and domain/TabShell.ts), and the main process is one client for the daemon.
// If two windows showed one terminal, the second connection would silently replace the first.
import { app, webContents } from 'electron';
// The channels of the group terminals (contract/ipc/terminals.ts) go through main's IPC adapter (Migration 04 S6).
import * as ipc from './ipc/adapter.ts';
import sender from './sender.js';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as projects from './projects.js';
import * as projectWindow from './project-window.js';
import * as tabs from './tabs.ts';
import { findProgram } from './find-program.ts';
import * as agents from './agents.ts';
import * as claudeImages from './claude-images.ts';
// The tab's kind, name, colour and icon are shared with the notification (sound.js, t645).
import { KINDS, lookOf, kindOf } from './tab-look.ts';
import * as i18n from './i18n.js';
// The time limit for the daemon's answer to the plugin calls readTab, writeTab, terminals (t1999): if it hangs, the answer is { error }, not an endless wait.
// The environment of the kermach browser command (the old name terminalus, t381): the channel, the project signature and the command folder in PATH go into every new terminal of the project.
import type { DaemonClient } from './daemon-wire.ts';
import {
  early,
  reviving,
  reviveLeft,
  notices,
  fresh,
  state,
  subs,
  type Ctx,
  exits,
  abandoned,
  typingIn,
  choosing,
  stateSubs,
} from './terminals/state.ts';
import { claudeHome, resumeIdOf } from './terminals/conversations.ts';
import { codexDirect, codexHookArgs } from './terminals/codex-install.ts';
import { ctxWinOk, isCardExtra, mcpRelease, CTX_MIN, CTX_MAX } from './terminals/launch-spec.ts';
import {
  titleOf,
  entryOf,
  pick,
  pickConnecting,
  pickSaved,
  pickLive,
  TASK_MARK,
  HAND_MARK,
} from './terminals/tab-view.ts';
import { attachTo, beginRevive, writeIn, onState } from './terminals/dispatch.ts';
import {
  revive,
  projectSessions,
  openTab,
  openFromPlugin,
  windowOfSession,
  writeTab,
  readTab,
  daemon,
  openAutoContinue,
  openLinkTerminal,
  projectTabs,
} from './terminals/service.ts';

const serveTerminals = ipc.part('terminals');
/**
 * The agent's state in a tab (t13): a code from the daemon to a word on screen. One for the tabs, the side panel and the Projects window.
 * Empty means there is no state: an ordinary terminal, or an agent before its first question.
 */
export const STATE_WORDS = {
  working: 'работает',
  waiting: 'требует ответа',
  done: 'готов',
  error: 'ошибка',
  exited: 'завершён',
} as const;
/** How many characters accumulate before the connection: more is no longer hand typing; the excess is thrown away with a line in main.log. */
const EARLY_MAX = 1 << 20;
/** The windows connected to the terminal. */
function* watchersOf(sid: string) {
  for (const [wcId, m] of subs) {
    if (!m.has(sid)) continue;
    const wc = webContents.fromId(wcId);
    if (wc && !wc.isDestroyed()) yield { wc, m };
  }
}

/**
 * A task file in the project folder (t1611): the board is not needed, and the agent reads a project file without a permission question.
 * The folders are made one by one, with a check: a link would take the write outside the project (like the Roadmap's ownDir, t556). The file may only be new (wx).
 */
function taskFile(project: string, text: string): { file: string; rel: string; first: string } {
  const dir = path.join(project, '.kermach', 'prompts');
  const root = fs.realpathSync(project);
  for (const d of [path.dirname(dir), dir]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d);
    const r = path.relative(root, fs.realpathSync(d));
    if (!r || r.startsWith('..') || path.isAbsolute(r))
      throw new Error(`папка ${path.relative(project, d)} ведёт за пределы проекта`);
  }
  try {
    fs.writeFileSync(path.join(dir, '.gitignore'), '# Kermach: длинные задания агентам — не для git.\n*\n', {
      flag: 'wx',
    });
  } catch (e) {
    if (!e || (e as any).code !== 'EEXIST') throw e;
  }
  const ref = `agent-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const file = path.join(dir, `${ref}.md`);
  // With a UTF-8 encoding mark (BOM, t1755): Codex on Windows reads the file with Get-Content in PowerShell 5.1, which without a BOM uses encoding 1251 and turns Cyrillic into garbage (like the handover digest, t1749).
  fs.writeFileSync(file, `\uFEFF${text}`, { flag: 'wx' });
  const rel = `.kermach/prompts/${ref}.md`;
  // Only letters, digits and spaces: the link also goes through a foreign .cmd wrapper.
  return {
    file,
    rel,
    first: `Задание целиком в файле ${rel} в папке проекта. Прочитай этот файл полностью и выполняй его как первое сообщение.`,
  };
}

/** The longest line we type into a tab as is (t1611); a longer one, or one of several lines, becomes a file and a link. */
const TYPED_MAX = 1000;
/** How long we wait for the tab screen to stop changing before typing after a start: ms and the number of identical snapshots in a row. The command answer deadline is 70 s. */
const TYPE_WAIT_MS = 20000;
const TYPE_QUIET = 4;
/**
 * The overall deadline for typing into an open tab (t1760), counted from the call: the typing queue, the quiet screen of a young tab and the wait until it becomes free (a permission request,
 * a menu, text typed by the person). The command answer deadline is 70 s (kermach.js ask): later the client would say "did not answer" while the task was sent after all, and the agent would repeat it.
 */
const FREE_WAIT_MS = 40000;
/** A tab younger than this may still be starting: before typing we wait for the screen to go quiet, as when typing after a start (t1760). */
const YOUNG_MS = 60000;
/**
 * How long after Enter we wait for the line on the screen of a sleeping tab (t1773): the daemon raises claude --resume and gives the input when it is ready
 * (WAKE_* in daemon/next/core/state-rules.ts: it waits for a quiet screen of 3 s, with a ceiling of 30 s). The command answer deadline is 70 s, and FREE_WAIT_MS also takes part of it: we wait no longer than 25 s.
 */
const WAKE_SEEN_MS = 25000;
/** A selection menu row: the marker ">", "❯" or "›", followed by the item number (t1760, busyOf). */
const MENU_ROW = /^\s*[│|]?\s*[>❯›]\s*\d+\.\s/m;
/** The Ctrl+R history search line of Claude 2.1.x under the field frame (t2047, like the daemon's inputBox after t2031): "search prompts:" or "no matching prompt: word". */
const SEARCH_ROW = /^\s*(search prompts|no matching prompt):/;

/**
 * Whether the Ctrl+R history search is open (t2047): a row "❯" or ">" (t2152) between the frame lines, and below the lines is the search line.
 * The field is then empty or holds a found line (d1006), Enter would send the found old command, and the task text would go into the search
 * (.kermach\proofs\t2047\real-before\screen-3-search-start.txt, screen-4-search-closed-start.txt). We look for the line only under the field: in the conversation above it means nothing.
 * @param plain the screen text
 */
function searchOpen(plain: string) {
  const rows = plain
    .split(/\r?\n/)
    .slice(-40)
    .filter((r) => r.trim());
  for (let i = rows.length - 2; i >= 0; i--) {
    if (!/^\s*[❯>](\s|$)/.test(rows[i]!) || !/^\s*─{3,}/.test(rows[i - 1] || '')) continue;
    return /^\s*─{10,}/.test(rows[i + 1]!) && rows.slice(i + 2).some((r) => SEARCH_ROW.test(r));
  }
  return false;
}
/** The row where fieldOfAnsi starts the field: the marker ">", "❯" or "›", which may be preceded by the frame "│" (t2048, pickOpen). */
const MARK_ROW = /^\s*[│|]?\s*[>❯›](\s|$)/;
/**
 * Whether Claude has a selection open instead of the input field (t2048): /rewind, /model and others. Claude draws the field with "❯" at the start of the line, and a selection item with an indent: "  ❯ (current)".
 * The real claude 2.1.327 colours the chosen item, and fieldOfAnsi by colours returns '' (without this check the task would go into the selection)
 * (.kermach\proofs\t2047\real-before\screen-6-rewind-start.txt). We take the bottom row with the marker, the same one fieldOfAnsi counts as the field.
 * Only for Claude tabs: Grok's field is in a frame with an indent "  │ >".
 * @param plain the screen text
 */
function pickOpen(plain: string) {
  const rows = plain.split(/\r?\n/).slice(-60);
  for (let i = rows.length - 1; i >= 0; i--) if (MARK_ROW.test(rows[i]!)) return /^\s+[>❯›]/.test(rows[i]!);
  return false;
}
/**
 * A line for typing into a tab (t1611). Multi-line text would be sent in pieces, a "/" would be taken by the agent as its own command, and control characters as keys:
 * such text, and long text, goes as a link to a file.
 */
// eslint-disable-next-line no-control-regex
const lineOf = (text: string, write: () => { first: string }) =>
  text.length > TYPED_MAX || /[\x00-\x1f\x7f-\x9f]/.test(text) || text.startsWith('/') ? write().first : text;

/** The tab screen text, empty on an error. */
async function screenOf(projectId: string, sid: string) {
  const t = await readTab(projectId, sid, 'text').catch(() => null);
  return t && typeof t === 'object' && 'text' in t ? String(t.text) : '';
}

/** Wait until the tab screen stops changing (the agent is starting), no longer than TYPE_WAIT_MS (t1611) and not past until. */
async function quietOf(projectId: string, sid: string, until?: number) {
  let last = '',
    same = 0;
  for (const end = Math.min(Date.now() + TYPE_WAIT_MS, until || Infinity); same < TYPE_QUIET && Date.now() < end;) {
    await new Promise((ok) => setTimeout(ok, 500));
    const now = await screenOf(projectId, sid);
    same = now.trim() && now === last ? same + 1 : 0;
    last = now;
  }
}

/**
 * Whether the line reached the agent (t1854, d686): the start of the line is on the screen but not in the input field.
 * The input field runs from the last prompt line ("❯" for Claude Code, "›" for Codex, ">" for the others) to the bottom of the screen:
 * a sent message goes into the history above, and the field at the bottom becomes empty. If there is no prompt, the old rule applies: the line is on the screen.
 * @param screen the screen text @param want the start of the line without spaces
 */
function sentOn(screen: string, want: string) {
  const flat = (s: string) => s.replace(/\s+/g, '');
  if (!flat(screen).includes(want)) return false;
  const rows = screen.split('\n');
  let at = -1;
  for (let i = rows.length - 1; i >= 0; i--)
    if (/^\s*[❯›>](\s|$)/.test(rows[i]!)) {
      at = i;
      break;
    }
  if (at < 0) return true;
  return !flat(rows.slice(at).join('\n')).includes(want);
}

/** The pause between the line and Enter, ms (d666). @param n the line length */
const enterPause = (n: number) => Math.min(1500, 150 + Math.round(n * 1.5));

/**
 * The line and Enter separately (t1611), then a check that the line is visible on the screen.
 * unsure (t1999) means the daemon did not answer the line write in time: the line may have gone into the tab, and it must not be sent again.
 */
async function typeLine(
  projectId: string,
  sid: string,
  line: string,
): Promise<{ seen: boolean } | { error: string; unsure?: true }> {
  const slept = await asleepOf(projectId, sid);
  const w = await writeTab(projectId, sid, line);
  if (w && 'error' in w) return w;
  // The pause grows with the line length (d666, t1676): Codex parses a paste longer, and Enter after 150 ms on 440 characters was lost 3 times out of 3,
  // after 600 ms 0 out of 3 (spikes\t1676-edges\codex-esc.txt). 150 + 1.5 ms per character, no more than 1.5 s: 440 characters give 810 ms.
  await new Promise((ok) => setTimeout(ok, enterPause(line.length)));
  // t2156: Codex 0.172 under load draws a paste longer than the pause, and an Enter before that becomes a line break in the field (t2154, spikes\t2156-agent-enter).
  // We wait until the field shows the whole line (the Roadmap's enterStateOf, like typeTo), no longer than TYPE_DRAW_MS; when the limit passes, Enter as before, a single one.
  // A sleeping tab needs no wait: the daemon holds the line and Enter until claude is ready.
  if (!slept) await drawnOf(projectId, sid, line);
  await writeTab(projectId, sid, '\r');
  const want = line.slice(0, 40).replace(/\s+/g, '');
  const seen = async () => sentOn(await screenOf(projectId, sid), want);
  await new Promise((ok) => setTimeout(ok, 1500));
  if (!slept) return { seen: await seen() };
  // A sleeping tab (t1751, t1773): the daemon held the input, raises claude --resume and gives the line only when it is ready (seconds).
  // We wait for the process to appear and then for the line on the screen; no longer than WAKE_SEEN_MS, otherwise an honest "not visible".
  const end = Date.now() + WAKE_SEEN_MS;
  while (Date.now() < end && (await asleepOf(projectId, sid))) await new Promise((ok) => setTimeout(ok, 300));
  while (Date.now() < end) {
    if (await seen()) return { seen: true };
    await new Promise((ok) => setTimeout(ok, 500));
  }
  return { seen: await seen() };
}

/** How long to wait for the typed line to appear in the input field, beyond the enterPause (t2156), ms. */
const TYPE_DRAW_MS = 10000;

/**
 * Wait until the tab's input field shows the line (t2156): the field state is the Roadmap's enterStateOf, as in typeTo.
 * clean means the line is in the field; none means the field is not visible (an unfamiliar agent); typed means there is foreign text in the field: nothing to wait for, Enter as before.
 * draw (not fully drawn) and other (the field does not yet hold the line) mean we wait, no longer than TYPE_DRAW_MS. The answer is the state in which we stopped waiting.
 */
async function drawnOf(projectId: string, sid: string, line: string) {
  let stateOf: (screen: string, text: string) => string;
  try {
    stateOf = require('../plugins/roadmap/main').enterStateOf;
  } catch {
    return 'none';
  }
  const end = Date.now() + TYPE_DRAW_MS;
  let st = 'none';
  for (;;) {
    const a = await readTab(projectId, sid, 'ansi').catch(() => null);
    const ansi = a && typeof a === 'object' && 'text' in a ? String(a.text) : '';
    st = ansi ? stateOf(ansi, line) : 'none';
    if ((st !== 'draw' && st !== 'other') || Date.now() >= end) break;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  if ((st === 'draw' || st === 'other') && state.ctx)
    state.ctx.log(
      `вкладка ${sid}: строка за ${TYPE_DRAW_MS / 1000} с не появилась в поле ввода (${st}) — Enter как раньше`,
    );
  return st;
}

/** Whether the tab is asleep (t1751: there is no process, asleep in the daemon's list). If there is no link or tab, false. */
async function asleepOf(projectId: string, sid: string) {
  const r = await daemon();
  if (!r.c) return false;
  try {
    const s = (await projectSessions(r.c, projectId)).find((x: any) => x.sid === sid);
    return !!(s && s.asleep);
  } catch {
    return false;
  }
}

/** The agent's input field from a screen with colours, parsed by the Roadmap (fieldOfAnsi, also used by limits/continue.js): the field text, '' for empty, null if the field is not visible. */
function fieldOf(ansi: string) {
  try {
    return require('../plugins/roadmap/main').fieldOfAnsi(ansi);
  } catch {
    return null;
  }
}

/**
 * Why a task cannot be typed into an open agent tab right now (t1760): Enter would answer a permission request or choose an item of a question,
 * and the line would merge with text typed by the person. '' means it can. A request is seen by the waiting state (the Claude and Codex hooks); for other agents, only by typed text.
 */
async function busyOf(projectId: string, sid: string): Promise<string> {
  const r = await daemon();
  if (!r.c) return r.error || 'нет связи с демоном';
  let s;
  try {
    s = (await projectSessions(r.c, projectId)).find((x: any) => x.sid === sid);
  } catch (err) {
    return String((err as any).message || err);
  }
  if (!s) return 'gone';
  if (s.state === 'waiting') return 'агент ждёт ответа на запрос разрешения или на вопрос';
  const a = await readTab(projectId, sid, 'ansi').catch(() => null);
  const f = a && typeof a === 'object' && 'text' in a ? fieldOf(String(a.text)) : null;
  const plain = await screenOf(projectId, sid);
  // The Ctrl+R search (t2047): by parsing the field is empty, and without this line the task would go into the search while Enter would send the found old command.
  if (searchOpen(plain)) return 'открыт поиск по истории (Ctrl+R)';
  // A selection without a field in Claude (t2048): by colours /rewind reads as an empty field, and /model as the text "Moremodels" from the row "▸ More models".
  if (kindOf(s) === 'claude' && pickOpen(plain)) return 'на экране меню выбора';
  if (f) return `в поле ввода набран текст («${f.slice(0, 40)}»)`;
  // A menu with numbers "❯ 1. Yes" (a question about trusting the folder at launch, a question without a hook): fieldOfAnsi returns null for it, as for an unfamiliar screen, so we tell them apart by rows.
  // Only when there is no field: if the field is recognised, the bottom row with the marker is the field, and "> 1. …" above it is an old message of the conversation.
  if (f === null && MENU_ROW.test(plain.split(/\r?\n/).slice(-25).join('\n'))) return 'на экране меню выбора';
  // The field is empty by colours, but there is none in plain text: a menu without numbers (like fieldIsEmpty in limits/continue.js): Enter would choose an item.
  if (f === '' && fieldOf(plain) === null) return 'на экране меню выбора';
  return '';
}

/**
 * A live tab of the same agent opened by kermach agent open (t1760, TASK_MARK) or by a person through "+" (t1769, HAND_MARK): not the one that called (from), and not hidden. If there are several, the newest.
 */
async function taskTabOf(p: { id: string }, kind: string, from: string): Promise<any> {
  const live = (await taskTabs(p.id, from)).filter((s) => kindOf(s) === kind);
  return live.length ? live[live.length - 1] : null;
}

/** The live kermach agent open tabs in the project (TASK_MARK), except from and the hidden ones, by opening time. If there is no daemon link, empty. */
async function taskTabs(projectId: string, from: string): Promise<any[]> {
  const r = await daemon();
  if (!r.c) return [];
  try {
    return (await projectSessions(r.c, projectId)).filter(
      (s: any) =>
        s.meta && (s.meta[TASK_MARK] === '1' || s.meta[HAND_MARK] === '1') && !s.meta.hidden && s.sid !== from,
    );
  } catch {
    return [];
  }
}

/** For kermach agent list (t1760): the agent kind to the number of its newest kermach agent open tab. The agent sees whom a task will reach in an already open tab. */
export async function taskTabsOf(projectId: string, from: string) {
  const out: Record<string, string> = {};
  for (const s of await taskTabs(projectId, from)) out[kindOf(s)] = String(s.sid);
  return out;
}

/**
 * A task into an already open agent tab (t1760): wait until it is free, type the line and Enter. Typing into one tab goes in a queue.
 * The answer gone means the tab was closed while we waited: then a new one is opened.
 * @param s the daemon session
 */
async function taskToTab(
  p: { id: string; path: string },
  s: any,
  text: string,
  write: () => { rel: string; first: string; file: string },
): Promise<
  { session: any; how: string; seen: boolean; reused: true } | { error: string; code?: number } | { gone: true }
> {
  const sid = String(s.sid);
  const end = Date.now() + FREE_WAIT_MS;
  const prev = typingIn.get(sid) || Promise.resolve();
  const run = prev.then(async () => {
    // The time number could not be parsed, so we count the tab as young: an extra wait for a quiet screen is better than typing into an agent that is starting.
    if (!(Date.now() - Date.parse(s.createdAt) >= YOUNG_MS)) await quietOf(p.id, sid, end);
    let why = await busyOf(p.id, sid);
    while (why && why !== 'gone' && Date.now() < end) {
      await new Promise((ok) => setTimeout(ok, 1000));
      why = await busyOf(p.id, sid);
    }
    if (why === 'gone') return { gone: true as true };
    const title = titleOf(s);
    if (why)
      return {
        error: `вкладка ${sid} «${title}» занята: ${why}. Ждал ${FREE_WAIT_MS / 1000} с, задание не отправлено. Повторите позже или откройте новую вкладку: --new`,
        code: 5,
      };
    let tf: { rel: string; first: string; file: string } | null = null;
    const line = lineOf(text, () => {
      tf = write();
      return tf;
    });
    const y = await typeLine(p.id, sid, line);
    if ('error' in y) {
      // t1999: whether the line arrived is unknown, so we leave the task file: the agent may have already received a link to it.
      if (y.unsure)
        return {
          error: `задание во вкладку ${sid} «${title}», может быть, ушло: ${y.error}. Посмотрите вкладку, прежде чем слать его заново`,
        };
      if (tf) {
        try {
          fs.unlinkSync((tf as any).file);
        } catch {}
      }
      return { error: `задание во вкладку ${sid} «${title}» не ушло: ${y.error}` };
    }
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid });
    (state.ctx as Ctx).log(
      `kermach agent open: задание в уже открытую вкладку ${sid} (${kindOf(s)}), ${text.length} знаков${tf ? `, файлом ${(tf as any).rel}` : ''}`,
    );
    return {
      session: pick(s),
      how: `введено в уже открытую вкладку${tf ? ` (файлом ${(tf as any).rel})` : ''}`,
      seen: y.seen,
      reused: true as true,
    };
  });
  const tail = run.catch(() => {});
  typingIn.set(sid, tail);
  tail.then(() => {
    if (typingIn.get(sid) === tail) typingIn.delete(sid);
  });
  return run;
}

/**
 * An agent tab with a task (kermach agent open, t1611). Plugins do not take part: it works even with the Roadmap plugin turned off.
 * The permissions are as for a tab from the "+" menu: Claude follows the project setting and has no keys of its own.
 * If the agent takes a task at launch and the text fits, it is an argument; if longer than the limit or starting with "-", a file and a link; a foreign .cmd wrapper (cmd-unsafe) and prompt: false mean typing into the tab after the start.
 * t1760, only for kermach agent open (o.cli): the tab gets a mark (TASK_MARK); if this agent already has a marked tab open, the task is typed into it;
 * fresh (--new) always opens a new one. from is the tab that called: we do not write into ourselves. Without o.cli it is always a new tab without a mark, as before t1760.
 * @param id the catalogue agent
 */
export async function openAgentTask(
  p: { id: string; path: string; bypass?: boolean },
  id: string,
  text: string,
  o?: { cli?: boolean; fresh?: boolean; from?: string },
): Promise<{ session: any; how: string; seen?: boolean; reused?: boolean } | { error: string; code?: number }> {
  const entry = agents.CATALOG.find((a) => a.id === id);
  if (!entry) return { error: `агента ${id} нет в каталоге` };
  const kind = agents.kindOfAgent(entry);
  // Only kermach agent open (o.cli) takes the mark and the reuse of a tab. "Hand over the conversation" (history) and agents in copies (git/multi) wait for a new tab, and for them everything is as before.
  const cli = !!(o && o.cli);
  const reuse = cli && !(o && o.fresh);
  const base = { kind, ...(kind === 'claude' ? { followBypass: true } : {}) };
  const open = (more?: any) => openFromPlugin(p, { ...base, ...more }, { core: true, task: cli });
  let tf: { file: string; rel: string; first: string } | null = null;
  const write = () => {
    tf = tf || taskFile(p.path, text);
    return tf;
  };
  const fileHow = () => `файлом ${(tf as any).rel}`;
  let late = kind.startsWith('agent:') && agents.promptFlag(id) === false;
  // The choice "into an open tab or a new one" goes in a queue per project + agent pair (t1760): two tasks in a row without a pause would otherwise both find no tab and open two.
  // We release the queue as soon as a tab is chosen or opened and its typing has entered typingIn: the next task will find it and stand behind this typing.
  const key = `${p.id}|${kind}`;
  let free: () => void = (): void => {};
  if (reuse) {
    const prev = choosing.get(key) || Promise.resolve();
    const mine = new Promise((ok) => {
      free = () => ok(undefined);
    });
    const chain = prev.then(() => mine);
    choosing.set(key, chain);
    chain.then(() => {
      if (choosing.get(key) === chain) choosing.delete(key);
    });
    await prev;
  }
  let r;
  try {
    if (reuse) {
      const s = await taskTabOf(p, kind, String((o && o.from) || ''));
      if (s) {
        const sending = taskToTab(p, s, text, write);
        free();
        const sent = await sending;
        if (!('gone' in sent)) return sent;
        tf = null;
      }
    }
    if (!late) {
      r =
        text.length > 16000 || text.startsWith('-')
          ? await open({ prompt: write().first })
          : await open({ prompt: text });
      if (r && (r as any).code === 'cmd-unsafe' && !tf) r = await open({ prompt: write().first });
      if (r && (r as any).code === 'cmd-unsafe') late = true;
    }
    if (!late) {
      free();
      if (!r || 'error' in r) {
        if (tf) {
          try {
            fs.unlinkSync((tf as any).file);
          } catch {}
        }
        return r || { error: 'нет ответа' };
      }
      return { session: r.session, how: tf ? fileHow() : 'первым сообщением при запуске' };
    }
    const line = lineOf(text, write);
    r = await open();
    if (!r || 'error' in r) {
      if (tf) {
        try {
          fs.unlinkSync((tf as any).file);
        } catch {}
      }
      return r || { error: 'нет ответа' };
    }
    const sid = r.session.sid;
    // While we wait for a quiet screen, a second task for the same agent will find this tab by its mark: it will stand in the typing queue behind this one.
    const job = (async () => {
      await quietOf(p.id, sid);
      return typeLine(p.id, sid, line);
    })();
    const tail = job.catch(() => {});
    typingIn.set(sid, tail);
    tail.then(() => {
      if (typingIn.get(sid) === tail) typingIn.delete(sid);
    });
    free();
    const y = await job;
    if ('error' in y) {
      if (y.unsure)
        return {
          error: `вкладка ${sid} открыта, задание в неё, может быть, ушло: ${y.error}. Посмотрите вкладку, прежде чем слать его заново`,
        };
      return {
        error: `вкладка ${sid} открыта, но задание в неё не ушло: ${y.error}. Закройте её и откройте заново или напишите агенту задание сами`,
      };
    }
    return { session: r.session, how: `введено во вкладку после старта${tf ? ` (${fileHow()})` : ''}`, seen: y.seen };
  } catch (e) {
    return { error: `задание не записано в файл: ${(e as any).message || e}` };
  } finally {
    free();
  }
}

/**
 * Show a project's hidden tab (t1059, ctx.showTab): the daemon removes meta.hidden, and the window draws it by updated, term:changed
 * with the full screen history (a snapshot at attach). focus: false means the window does not switch to it.
 */
export async function showFromPlugin(
  p: { id: string; path: string },
  sid: string,
  o?: { focus?: boolean },
): Promise<{ ok: true } | { error: string }> {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
    if (!s) return { error: `у проекта нет терминала ${sid}` };
    if (s.meta && s.meta.hidden) await r.c.request('update', { sid, meta: { hidden: null } });
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
  // The tabs file: without the mark, otherwise revive after a reboot would hide it again.
  const c = state.ctx as Ctx;
  const t = tabs.load(c.dataDir, p.id, c.log).tabs.find((x) => x.sid === sid);
  if (t && t.hidden) tabs.replace(c.dataDir, p.id, sid, { ...t, hidden: undefined }, c.log);
  c.log(`показал скрытую вкладку ${sid} в ${p.path}`);
  if (!o || o.focus !== false) {
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid });
  }
  return { ok: true };
}

/**
 * Hide a shown project tab again (d307, ctx.hideTab, the "Hide in background" item of the tab menu): the daemon sets meta.hidden,
 * the tabs file gets hidden, and the window removes it from the strip by term:hide and unsubscribes from the output. The terminal keeps working, and "in background: N" shows it.
 */
export async function hideFromPlugin(
  p: { id: string; path: string },
  sid: string,
): Promise<{ ok: true } | { error: string }> {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
    if (!s) return { error: `у проекта нет терминала ${sid}` };
    if (!(s.meta && s.meta.hidden)) await r.c.request('update', { sid, meta: { hidden: true } });
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
  const c = state.ctx as Ctx;
  const t = tabs.load(c.dataDir, p.id, c.log).tabs.find((x) => x.sid === sid);
  if (t && !t.hidden) tabs.replace(c.dataDir, p.id, sid, { ...t, hidden: '1' }, c.log);
  // The window does not write output to a hidden tab, so we remove the subscription, otherwise it would pile up in a window without a tab. Showing means a new attach with a snapshot.
  const w = projectWindow.windowFor(p.id);
  if (w && !w.isDestroyed()) {
    const m = subs.get(w.webContents.id);
    const off = m && m.get(sid);
    if (m) m.delete(sid);
    try {
      off && off();
    } catch {}
    ipc.emit(w.webContents, 'term:hide', { sid });
  }
  c.log(`спрятал вкладку ${sid} в ${p.path}`);
  return { ok: true };
}

/** The handlers, once per process. */
export function register(c: Ctx) {
  if (state.ctx) return;
  state.ctx = c;
  const log = c.log;
  const since = () => (c.t0 ? `; от запуска ${Date.now() - c.t0} мс` : '');

  // The event handlers go per client: the first one and the new one after a link break (t125).
  const wire = (d: DaemonClient) => {
    const again = !!lost;
    state.client = d;
    // The window's tabs are updated by the daemon's events: a new terminal, a name or colour change, an exit.
    const changed = (m: any) => {
      const w = windowOfSession(m.session);
      if (w) ipc.emit(w.webContents, 'term:changed');
    };
    d.on('created', changed);
    d.on('updated', changed);
    // The hidden tabs (t1059) by number come from created/updated and one list at connection: the state event without a window watching
    // does not need a list request every time (t1085).
    const hiddenS: Map<string, any> = new Map();
    const noteHidden = (s: any) => {
      if (!s || !s.sid) return;
      if (s.meta && s.meta.hidden) hiddenS.set(s.sid, s);
      else hiddenS.delete(s.sid);
    };
    d.on('created', (m: any) => noteHidden(m.session));
    d.on('updated', (m: any) => noteHidden(m.session));
    d.request('list').then(
      (r: any) => {
        for (const s of r.sessions || []) if (!hiddenS.has(s.sid)) noteHidden(s);
      },
      () => {},
    );
    // The sleep threshold of Claude tabs from Settings (t1771) goes to every new client: after a restart the daemon knows only the default.
    sendSleep(d);
    // The agent changed the conversation (/clear) or Codex sent its first number (SessionStart, t777), and the daemon sent a new meta.claudeSessionId
    // or meta.codexSessionId. It goes to the tabs file at once, even without a window: otherwise after a machine reboot the tab would start
    // with the old conversation, and a Codex whose window was closed before SessionStart would start with a new one (t793).
    d.on('updated', (m: any) => {
      const s = m.session;
      const kind = s && kindOf(s);
      if (kind !== 'claude' && kind !== 'codex') return;
      const field = kind === 'claude' ? 'claudeSessionId' : 'codexSessionId';
      const id = s.meta && s.meta[field];
      if (!id || !s.project) return;
      const pid = projects.projectId(s.project);
      const t = tabs.load(c.dataDir, pid, log).tabs.find((x) => x.sid === s.sid);
      if (!t || (t as any)[field] === id) return;
      tabs.patch(c.dataDir, pid, s.sid, { [field]: id } as any, log);
      log(
        `вкладка ${s.sid} в ${s.project}: разговор ${kind === 'claude' ? 'Claude' : 'Codex'} ${(t as any)[field] || 'нет'} → ${id}`,
      );
    });
    // The agent's state changed, so the window rereads the list, as on a name change. The Projects window does not listen to this event yet (t31).
    d.on('state', (m: any) => {
      const ws = [...watchersOf(m.sid)];
      for (const { wc } of ws) ipc.emit(wc, 'term:changed');
      // The window does not look at a hidden tab (t1059), but the "in background" list shows its state (t1061): for the project window too.
      const hs = ws.length ? null : hiddenS.get(m.sid);
      const w = hs ? windowOfSession(hs) : null;
      if (w) ipc.emit(w.webContents, 'term:changed');
      // The plugin subscribers (t276): the terminal's project comes from the daemon's list, and the event has only the number. One request per event, not per subscriber.
      if (!stateSubs.size) return;
      d.request('list').then(
        (r: any) => {
          const s = (r.sessions || []).find((x: any) => x.sid === m.sid);
          if (!s || !s.project) return;
          const pid = projects.projectId(s.project);
          const ev = { sid: m.sid, state: String(m.state || ''), by: String(m.by || ''), at: m.at };
          for (const sub of [...stateSubs]) {
            if (sub.projectId !== pid) continue;
            try {
              sub.cb(ev);
            } catch (e) {
              log(`состояние ${m.sid}: ошибка у подписчика: ${e instanceof Error ? e.stack : e}`);
            }
          }
        },
        () => {},
      );
    });
    d.on('exit', (m: any) => {
      // An old daemon does not send state in exit, so the tab is simply finished.
      if (m.state === 'error') exits.set(m.sid, 'error');
      else exits.delete(m.sid);
      // The window does not look at a hidden tab (t1059), and without this "in background: N" would count it even after the exit (t1724), like state above.
      const hs = hiddenS.get(m.sid);
      hiddenS.delete(m.sid);
      const hw = hs && ![...watchersOf(m.sid)].length ? windowOfSession(hs) : null;
      if (hw) ipc.emit(hw.webContents, 'term:changed');
      mcpRelease(m.sid);
      for (const { wc, m: table } of [...watchersOf(m.sid)]) {
        const off = table.get(m.sid);
        table.delete(m.sid);
        try {
          off && off();
        } catch {}
        ipc.emit(wc, 'term:exit', { sid: m.sid, code: m.code, state: m.state === 'error' ? 'error' : 'exited' });
        ipc.emit(wc, 'term:changed');
      }
    });
    d.on('close', () => {
      if (state.client !== d) return;
      state.client = null;
      lost = true;
      subs.clear();
      for (const wc of webContents.getAllWebContents())
        if (!wc.isDestroyed() && projectWindow.projectOf(wc)) ipc.emit(wc, 'term:lost');
    });
    // The link returned: the open project windows reread the tab list.
    if (again)
      for (const wc of webContents.getAllWebContents())
        if (!wc.isDestroyed() && projectWindow.projectOf(wc)) ipc.emit(wc, 'term:changed');
  };
  // An agent started by hand in a terminal (t406): if it was recognised or lost, the windows of these tabs reread the list.
  agents.watchShells({
    sessions: async () => (state.client ? (await state.client.request('list')).sessions : []),
    log,
    onQuit: (fn: () => void) => app.on('will-quit', fn),
  });
  agents.onRunning((sids) => {
    const seen = new Set();
    for (const sid of sids)
      for (const { wc } of [...watchersOf(sid)])
        if (!seen.has(wc.id)) {
          seen.add(wc.id);
          ipc.emit(wc, 'term:changed');
        }
    // To the daemon, who was started by hand (t1858, d399): it uses it to set the state from the title. An old daemon does not know the command, so one journal line.
    const d = state.client;
    if (!d || runsRefused === d) return;
    for (const sid of sids) {
      const kind = agents.runningIn(sid);
      d.request('runs', { sid, runs: kind }).catch((err: any) => {
        const msg = String((err && err.message) || err);
        // The tab closed between the poll and the request: this is not a daemon refusal.
        if (/нет терминала/.test(msg) || runsRefused === d) return;
        runsRefused = d;
        log(
          `агент в терминале демону не передан: ${msg} — состояние у такой вкладки появится после перезапуска демона`,
        );
      });
    }
  });
  /** The daemon client that refused the runs command (t1858): an old daemon, so we send no more. */
  let runsRefused: any = null;
  /** The link has already broken once: the next client is new. */
  let lost = false;
  if (c.link) c.link.onClient(wire);
  else c.daemon.then(wire, () => {});
  /** The sleep threshold the daemon has already accepted (t1771): a change of other settings sends no request. */
  let sleepSent = -1;
  /** The daemon client that refused the sleep command (t1836): an old daemon, so we send it no more requests, and Settings says "after a restart". */
  let sleepRefused: any = null;
  /** The sleep threshold from Settings goes to the daemon with a sleep request. An old daemon does not know the command, so one journal line, and the tabs work with its threshold. */
  function sendSleep(d: any) {
    if (sleepRefused === d) return;
    const min = require('./settings').get().sleepMin;
    d.request('sleep', { min }).then(
      (r: any) => {
        sleepSent = min;
        if (sleepRefused !== d) sleepRefused = null;
        if (r && r.env)
          log(
            `порог сна вкладок Claude: в «Настройках» ${min} мин, а у демона переменная KERMACH_SLEEP_MIN — действует ${r.min} мин`,
          );
      },
      (err: any) => {
        if (sleepRefused === d) return;
        sleepRefused = d;
        log(
          `порог сна вкладок Claude демону не передан: ${(err && err.message) || err} — заработает после перезапуска демона`,
        );
      },
    );
  }
  require('./settings').onChange((s: any) => {
    if (state.client && s.sleepMin !== sleepSent) sendSleep(state.client);
  });
  // Settings, General (t1836): whether the daemon accepted the sleep threshold. refused means the current daemon does not know the command.
  serveTerminals('term:sleepState', (e) => {
    if (!sender.allowed(e, 'term:sleepState')) return sender.refused();
    return { refused: !!state.client && sleepRefused === state.client };
  });

  // The window's tab list. open is the first call at window opening: tabs without a live terminal are started again.
  // Only at opening: otherwise a Claude that was exited in an open window would be started again at once.
  serveTerminals('term:list', async (e, o) => {
    if (!sender.allowed(e, 'term:list')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The window's first list failed and the window does not repeat it (project-page.js, first.error): there will be no revive in this window, and the tabs are closed for plugins (t582).
    const r = await daemon();
    if (!r.c) {
      if (o && o.open) beginRevive(e.sender);
      return r;
    }
    try {
      let job = reviving.get(p.id);
      if (!job && o && o.open) {
        // The "waiting to start" list comes before the answer to the window, so that the very first list already shows them as "connecting".
        const liveNow = new Set((await projectSessions(r.c, p.id)).map((x: any) => x.sid));
        reviveLeft.set(
          p.id,
          new Set(
            tabs
              .load(c.dataDir, p.id, log)
              .tabs.filter((t) => !liveNow.has(t.sid))
              .map((t) => t.sid),
          ),
        );
        job = revive(c, r.c, p, Number(o.cols) || 80, Number(o.rows) || 24)
          .catch((err) => {
            log(`запуск вкладок заново в ${p.path}: ${err}`);
          })
          .finally(() => {
            reviving.delete(p.id);
            reviveLeft.delete(p.id);
          });
        reviving.set(p.id, job);
      }
      // In the same tick as the reviveLeft queue: projectTabs does not see a gap "the window began, there is no queue" (t582).
      if (o && o.open) beginRevive(e.sender);
      // We do not wait (t192): the window receives the list at once, tabs without a terminal show "connecting"; each started one sends term:changed.
      const live = (await projectSessions(r.c, p.id)).filter((x: any) => !abandoned.has(x.sid));
      const bySid = new Map(live.map((s: any) => [s.sid, s]));
      // The order comes from the tabs file; the file appends terminals that are not in it to the end. The finished ones come with data from the file.
      const order = tabs.arrange(c.dataDir, p.id, live.map(entryOf), log);
      const saved = new Map(tabs.load(c.dataDir, p.id, log).tabs.map((t) => [t.sid, t]));
      const left = reviveLeft.get(p.id);
      const savedPick = (sid: string) => {
        const t = saved.get(sid) as import('./tabs').TabEntry;
        return left && left.has(sid) ? pickConnecting(t, p.path) : pickSaved(t, p.path);
      };
      agents.pokeShells();
      return { sessions: order.map((x) => (x.live ? pickLive(bySid.get(x.sid)) : savedPick(x.sid))) };
    } catch (err) {
      if (o && o.open) beginRevive(e.sender);
      return { error: String(err) };
    }
  });

  // A new tab: a terminal at the daemon and an immediate connection of the window to it. opts come from a plugin (host.openTab, t253) or { agent } of a Claude agent item.
  // The "+" menu and the empty window's buttons add human: true, and the item "Claude without permission questions" adds bypass: true too (t851); host.openTab does not let these fields through.
  // The code of the page's plugins runs in the same window (sender.js), so there is no full boundary here: even now it can write a command into a terminal (term:write).
  serveTerminals('term:create', async (e, { kind, cols, rows, opts }) => {
    if (!sender.allowed(e, 'term:create')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const plain = !!opts && typeof opts === 'object' && !Array.isArray(opts);
    const { human, bypass, ...rest } = plain ? opts : ({} as any);
    return openTab(
      p,
      kind,
      plain ? (Object.keys(rest).length ? rest : undefined) : opts,
      cols,
      rows,
      e.sender,
      human === true ? { bypass: bypass === true } : null,
      false,
      human === true ? { [HAND_MARK]: '1' } : undefined,
    );
  });

  /** The window's queue to a terminal (t446): it exists while attach waits for an answer or the accumulated input is still being sent. */
  const queueOf = (wcId: number, sid: string) => early.get(`${wcId} ${sid}`) || null;

  /** Put into the queue before the connection; beyond EARLY_MAX it is not put, with one line in main.log. */
  function pushEarly(h: any, sid: string, item: any, size: number) {
    if (h.len + size > EARLY_MAX) {
      if (!h.over) log(`ввод до подключения к терминалу ${sid}: больше ${EARLY_MAX} знаков, лишнее выброшено`);
      h.over = true;
      return false;
    }
    h.q.push(item);
    h.len += size;
    return true;
  }

  /**
   * Connected: the queue goes to the terminal in order. A paste checks the agent in its turn (await), and the keystrokes behind it wait, so the queue is not overtaken.
   * Then the last size. A new attach of the same window is still waiting (t210), and the queue and size remain for it.
   * It writes into the link of the last successful attach (h.to). If the link broke while a paste waited for the check (the Codex review), it does not write further:
   * an attach through the new link has already answered, so h.to is new and we write into it; if it is still waiting, the queue is its; if nobody waits, a drop, like typing without a subscription.
   */
  async function drain(key: string, h: any, wc: import('electron').WebContents, sid: string) {
    h.busy = true;
    let keys = 0,
      pastes = 0;
    while (h.q.length && early.get(key) === h && state.client === h.to) {
      const d = h.q.shift();
      h.len -= typeof d === 'string' ? d.length : String(d.text).length;
      if (typeof d === 'string') {
        writeIn(h.to, sid, d);
        keys++;
        continue;
      }
      // Only the pastes that reached the terminal go into the "handed over" line (t459): one that did not pass the agent check is not handed over.
      const sent = await pasteIn(wc, sid, d.text, d.mode).catch(() => false);
      if (sent) pastes++;
      d.done(sent);
    }
    h.busy = false;
    if (early.get(key) !== h) return;
    const size = !h.n && state.client === h.to && h.size && subs.get(wc.id)?.has(sid) ? h.size : null;
    if (keys || pastes || size)
      log(
        `ввод до подключения отдан терминалу ${sid}: нажатий ${keys}, вставок ${pastes}${size ? `, размер ${size.cols}×${size.rows}` : ''}`,
      );
    if (state.client !== h.to) {
      if (!h.n) dropEarly(key, h, sid, 'связь с демоном оборвалась, пока ввод уходил');
      return;
    }
    if (h.n) return;
    early.delete(key);
    if (size) h.to.send('resize', { sid, cols: size.cols, rows: size.rows });
    h.size = null;
  }

  /** Not connected: the queue and size go nowhere, and the pastes get false. */
  function dropEarly(key: string, h: any, sid: string, why: string) {
    if (early.get(key) === h) early.delete(key);
    const q = h.q,
      len = h.len;
    h.q = [];
    h.len = 0;
    h.size = null;
    for (const d of q) if (typeof d !== 'string') d.done(false);
    if (q.length) log(`ввод до подключения к терминалу ${sid} выброшен, знаков: ${len} — ${why}`);
  }

  // First all control characters are struck out (ESC, CR, C1): the page could have closed the brackets and "pressed" Enter.
  // A plain terminal (t406, an edit after Codex): the agent is checked against a fresh process table at the moment of the paste, and if it exited while the snapshot was being fixed,
  // we do not write; and the line breaks become spaces: PowerShell executes lines from inside the paste brackets, and Enter must be pressed by the person.
  /** A paste from a page into a connected terminal. */
  async function pasteIn(wc: import('electron').WebContents, sid: string, text: any, mode: any) {
    if (!state.client) return false;
    let s = null;
    try {
      s = ((await state.client.request('list')).sessions || []).find((x: any) => x.sid === sid);
    } catch {}
    if (!s || s.alive === false) return false;
    const shell = agents.isShell(s);
    if (shell) {
      const k = await agents.agentNow(s);
      if (!agents.takesPics(k)) {
        log(`вставка в терминал ${sid} не сделана: агента в нём уже нет`);
        return false;
      }
    } else if (!agents.takesPics(kindOf(s))) return false;
    const clean = String(text).replace(
      mode === 'path' ? /[\x00-\x1f\x7f-\x9f]/g : /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
      '',
    );
    const body = shell ? clean.replace(/[\t\n]/g, ' ') : clean.replace(/\n/g, '\r');
    if (!state.client || !subs.get(wc.id)?.has(sid)) return false;
    state.client.send('write', { sid, data: `\x1b[200~${body}\x1b[201~` });
    return true;
  }

  // The connection to a project's live terminal happens at window opening and for terminals opened not from this window.
  serveTerminals('term:attach', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:attach')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The typing queue is set before the first await: keystrokes come right after the attach request (t446).
    const wcId = e.sender.id;
    const key = `${wcId} ${sid}`;
    const h = early.get(key) || { q: [], n: 0, len: 0, over: false, busy: false, size: null, to: null };
    h.n++;
    early.set(key, h);
    /**
     * The attach answer came: the queue goes to the terminal (to) or nowhere with a reason. A new attach of the same window is still waiting (t210), and the queue is its.
     * If the last one failed but an earlier attach had already connected the window and its subscription is alive (t446b), the queue goes to that one and not nowhere.
     */
    const release = (to: any, why: string) => {
      if (early.get(key) !== h) return;
      if (--h.n > 0 && !to) return;
      if (to) {
        h.to = to;
        if (!h.busy) drain(key, h, e.sender, sid);
        return;
      }
      if (h.to && state.client === h.to && subs.get(wcId)?.has(sid)) {
        if (!h.busy) drain(key, h, e.sender, sid);
        return;
      }
      dropEarly(key, h, sid, why);
    };
    const r = await daemon();
    if (!r.c) {
      release(null, r.error);
      return r;
    }
    try {
      const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
      if (!s) {
        release(null, `у проекта нет терминала ${sid}`);
        return { error: `у проекта нет терминала ${sid}` };
      }
      await attachTo(r.c, e.sender, sid, cols, rows);
      log(
        `подключился к живому ${lookOf(kindOf(s)).title} в ${p.path}: терминал ${sid}, pid ${s.pid}${s.meta && s.meta.claudeSessionId ? `, разговор ${s.meta.claudeSessionId}` : ''}${since()}`,
      );
      // No IPC call gets in between the daemon's answer and this line (the continuation of await is a microtask): the queue goes out before new keystrokes.
      release(state.client === r.c ? r.c : null, 'связь с демоном сменилась');
      return { ok: true };
    } catch (err) {
      const msg = String((err as any).message || err);
      release(null, msg);
      return { error: msg };
    }
  });

  /** A project's live terminal at the daemon; null if there is no daemon or the terminal finished. */
  async function liveOf(r: any, id: string, sid: string) {
    if (!r.c) return null;
    try {
      return (await projectSessions(r.c, id)).find((x: any) => x.sid === sid) || null;
    } catch {
      return null;
    }
  }

  // "Colour and icon", "Rename". For a live terminal the daemon is the main source: otherwise at the next window opening
  // the tabs file would be rewritten with the old name from the daemon (tabs.arrange). For a finished one, only the file.
  serveTerminals('term:update', async (e, { sid, fields }) => {
    if (!sender.allowed(e, 'term:update')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const f = projects.checkLook(fields, ['title', 'color', 'icon']);
    if (!f.fields) return f;
    const r = await daemon();
    const live = await liveOf(r, p.id, sid);
    if (live) {
      try {
        await (r.c as any).request('update', { sid, ...f.fields });
      } catch (err) {
        return { error: String((err as any).message || err) };
      }
    }
    // The daemon sets the manual-name flag itself (titleManual in daemon/next/core/line.ts); for a finished tab, here.
    const inFile = tabs.patch(
      c.dataDir,
      p.id,
      sid,
      'title' in f.fields ? { ...f.fields, titleManual: '1' } : f.fields,
      log,
    );
    if (!live && !inFile) return { error: `у проекта нет вкладки ${sid}` };
    log(`вкладка ${sid} в ${p.path}${live ? '' : ' (завершённая)'}: ${JSON.stringify(f.fields)}`);
    return { ok: true, fields: f.fields };
  });

  // The window opened the tab on screen (t1470): the daemon clears its "not looked at" mark. There is no answer, as the window does not wait; if there is no daemon or tab, nothing.
  serveTerminals('term:seen', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:seen') || !projectWindow.projectOf(e.sender)) return;
    const r = await daemon();
    if (r.c) (r.c as any).request('seen', { sid: String(sid || '') }).catch(() => {});
  });

  // "Show" in the "in background" list (t1061): a window's hidden tab goes the same way as a plugin's ctx.showTab.
  serveTerminals('term:unhide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:unhide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return showFromPlugin(p, String(sid || ''));
  });
  // "Hide in background" in the tab menu (d307): back to the "in background" list.
  serveTerminals('term:hide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:hide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return hideFromPlugin(p, String(sid || ''));
  });
  // "Cache warm-up" in the Claude tab menu (t1795): the daemon sets or removes meta.warm, and the tabs file gets warm so that revive turns it on again.
  serveTerminals('term:warm', async (e, { sid, on }) => {
    if (!sender.allowed(e, 'term:warm')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const r = await daemon();
    const live = await liveOf(r, p.id, id);
    if (!live) return { error: `у проекта нет живого терминала ${id}` };
    // t2029: also for a terminal with a claude started by hand (runs from the daemon). It can always be turned off: claude could have already exited.
    if (on && (!live.meta || (live.meta.kind !== 'claude' && live.runs !== 'claude')))
      return { error: 'прогрев кеша — только у вкладки Claude или терминала, где запущен claude' };
    try {
      await (r.c as any).request('update', { sid: id, meta: { warm: on ? '1' : null } });
    } catch (err) {
      return { error: String((err as any).message || err) };
    }
    const t = tabs.load(c.dataDir, p.id, log).tabs.find((x) => x.sid === id);
    if (t) tabs.replace(c.dataDir, p.id, id, { ...t, warm: on ? '1' : undefined }, log);
    log(`вкладка ${id} в ${p.path}: прогрев кеша ${on ? 'включён' : 'выключен'}`);
    return { ok: true };
  });

  /**
   * The Claude tab's own for the context window (t2081): a live one, Claude on a subscription, not a Roadmap card's tab.
   * @param r the daemon() answer
   */
  async function ctxTab(r: any, p: { id: string }, id: string): Promise<{ live: any } | { error: string }> {
    const live = await liveOf(r, p.id, id);
    if (!live) return { error: `у проекта нет живого терминала ${id}` };
    if (!live.meta || live.meta.kind !== 'claude')
      return { error: i18n.t('term.ctxOnlyClaude', 'окно контекста — только у вкладки Claude') };
    if (isCardExtra(live.meta.extra))
      return { error: i18n.t('term.ctxCard', 'у вкладки карты окно контекста задаёт «Роадмап»') };
    return { live };
  }
  // "Context window…" in the Claude tab menu (t2081): value is the number of tokens as a string (100 thousand to 1 million) or '' meaning "as for everyone".
  // The daemon keeps meta.ctxWin and the tabs file keeps ctxWin; claude gets the key at the tab's next launch (revive, "Restart now").
  serveTerminals('term:ctxWin', async (e, { sid, value }) => {
    if (!sender.allowed(e, 'term:ctxWin')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const v = value === '' ? '' : String(value);
    if (v && !ctxWinOk(v))
      return {
        error: i18n.t('term.ctxBad', 'окно контекста — целое число от {min} до {max} токенов', {
          min: CTX_MIN,
          max: CTX_MAX,
        }),
      };
    const r = await daemon();
    const tab = await ctxTab(r, p, id);
    if ('error' in tab) return tab;
    try {
      await (r.c as any).request('update', { sid: id, meta: { ctxWin: v || null } });
    } catch (err) {
      return { error: String((err as any).message || err) };
    }
    const t = tabs.load(c.dataDir, p.id, log).tabs.find((x) => x.sid === id);
    if (t) tabs.replace(c.dataDir, p.id, id, { ...t, ctxWin: v || undefined }, log);
    const run = tab.live.meta && ctxWinOk(tab.live.meta.ctxRun) ? String(tab.live.meta.ctxRun) : '';
    log(
      `вкладка ${id} в ${p.path}: окно контекста ${v || 'как у всех'}${v === run ? '' : ', подействует после перезапуска вкладки'}`,
    );
    return { ok: true, ctxWin: v, ctxRun: run };
  });
  // The shared window from the Claude settings (t2081, "As for everyone (now N)"): autoCompactWindow in settings.json of the settings folder. Read only.
  serveTerminals('term:ctxDefault', (e) => {
    if (!sender.allowed(e, 'term:ctxDefault')) return sender.refused();
    try {
      const v = JSON.parse(fs.readFileSync(path.join(claudeHome(), 'settings.json'), 'utf8')).autoCompactWindow;
      return { value: typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' ? v : '' };
    } catch {
      return { value: '' };
    }
  });
  // "Restart now" (t2081): the Claude tab is closed and started again by the same path as at window opening (revive),
  // with the same conversation, name, place in the strip and the new context window. The terminal number changes, as for any restarted tab.
  serveTerminals('term:restart', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:restart')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const r = await daemon();
    const tab = await ctxTab(r, p, id);
    if ('error' in tab) return tab;
    if (reviving.get(p.id))
      return { error: i18n.t('term.restartBusy', 'вкладки окна ещё запускаются — повторите через минуту') };
    if (!tabs.load(c.dataDir, p.id, log).tabs.some((x) => x.sid === id))
      return { error: `вкладки ${id} нет в файле вкладок` };
    const cl = r.c as any;
    // The queue goes before the terminal stops: the window's list at once gives the tab as "connecting" (pickConnecting) and not "finished",
    // and the window will replace it with the new tab in the same place (project-page.js, t192). reviving holds a second restart and the window opening.
    let release: (v?: any) => void = (): void => {};
    const job = new Promise<void>((res) => {
      release = res;
    });
    reviving.set(p.id, job);
    reviveLeft.set(p.id, new Set([id]));
    try {
      try {
        await cl.request('kill', { sid: id });
      } catch (err) {
        return { error: String((err as any).message || err) };
      }
      // The daemon keeps only live terminals in list: we wait until the terminal exits, otherwise revive would see the conversation as busy.
      for (let i = 0; i < 75 && (await projectSessions(cl, p.id)).some((x: any) => x.sid === id); i++)
        await new Promise((res) => setTimeout(res, 200));
      if ((await projectSessions(cl, p.id)).some((x: any) => x.sid === id))
        return { error: `терминал ${id} не вышел за 15 с` };
      log(`вкладка ${id} в ${p.path}: перезапуск по просьбе человека (окно контекста)`);
      await revive(c, cl, p, Number(cols) || 80, Number(rows) || 24).catch((err) => {
        log(`перезапуск вкладки ${id} в ${p.path}: ${err}`);
      });
      return notices.has(id) ? { error: notices.get(id) } : { ok: true };
    } finally {
      if (reviving.get(p.id) === job) reviving.delete(p.id);
      reviveLeft.delete(p.id);
      release();
      const w = projectWindow.windowFor(p.id);
      if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:changed');
    }
  });

  // Tab order by mouse (t211): the window sends the terminal numbers in the new order, and the tabs file rearranges them.
  // The "Codex hook" line in Settings (t797): the Projects window too, and the window may have no project.
  serveTerminals('codexHook:status', (e) =>
    sender.allowed(e, 'codexHook:status') ? state.codexCheck : sender.refused(),
  );
  serveTerminals('codexHook:recheck', async (e) => {
    if (!sender.allowed(e, 'codexHook:recheck')) return sender.refused();
    const r = await daemon();
    if (!r.c) return { error: r.error || 'нет связи с демоном' };
    if (!r.c.codexHookArgs.length) return { error: i18n.t('term.codexHookNone', 'демон запущен без хука Codex') };
    const found = findProgram('codex');
    if (!found || !codexDirect(found))
      return {
        error: i18n.t(
          'term.codexHookNoProgram',
          'Codex не найден или запускается своей обёрткой .cmd — хук не передаётся',
        ),
      };
    await codexHookArgs(r.c, os.homedir(), true);
    log(
      `хук Codex проверен снова из «Настроек»: ${state.codexCheck ? `${state.codexCheck.state}${state.codexCheck.why ? ` (${state.codexCheck.why})` : ''}` : 'итога нет'}`,
    );
    return state.codexCheck;
  });
  serveTerminals('term:reorder', (e, { sids }) => {
    if (!sender.allowed(e, 'term:reorder')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    if (!Array.isArray(sids) || sids.length > 500 || sids.some((x) => typeof x !== 'string'))
      return { error: 'порядок вкладок: ждал список номеров' };
    const changed = tabs.reorder(c.dataDir, p.id, sids, log);
    if (changed) log(`порядок вкладок в ${p.path}: ${sids.length}`);
    return { ok: true, changed };
  });

  // "Close terminal": a live one is stopped first and then removed from the tabs file.
  // The answer comes only after the exit: otherwise the tab list could see the terminal alive and append it to the file again.
  // The daemon removes a terminal from its list before it broadcasts the exit (daemon/next/Daemon.ts, the exit handler).
  serveTerminals('term:close', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:close')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The tab is still "connecting" (t192): we remove it from the launch queue before anything else.
    const waiting = reviveLeft.get(p.id);
    if (waiting) waiting.delete(sid);
    const r = await daemon();
    const live = await liveOf(r, p.id, sid);
    if (live) {
      const d = r.c as DaemonClient;
      let on: (m: any) => void = (): void => {};
      let timer: NodeJS.Timeout | undefined;
      const gone = new Promise((resolve) => {
        on = (m) => {
          if (m.sid === sid) resolve(true);
        };
        timer = setTimeout(() => resolve(false), 5000);
        d.on('exit', on);
      });
      try {
        await d.request('kill', { sid });
        if (!(await gone)) return { error: i18n.t('term.stopSlow', 'терминал не остановился за 5 секунд') };
      } catch (err) {
        return { error: String((err as any).message || err) };
      } finally {
        clearTimeout(timer);
        d.off('exit', on);
      }
    }
    tabs.remove(c.dataDir, p.id, sid, log);
    exits.delete(sid);
    notices.delete(sid);
    fresh.delete(sid);
    log(
      `закрыл вкладку ${sid} в ${p.path}${live ? `: остановил ${lookOf(kindOf(live)).title}, pid ${live.pid}${live.meta && live.meta.claudeSessionId ? `, разговор ${live.meta.claudeSessionId}` : ''}` : ' (завершённая)'}`,
    );
    return { ok: true };
  });

  // Keys and size go only to the terminals the window is connected to.
  // The window is still connecting to this terminal or giving out what accumulated (t446): the keystroke stands in the queue behind the previous ones.
  ipc.serveRaw('term:write', (e, { sid, data }) => {
    if (!sender.allowed(e, 'term:write')) return;
    const h = queueOf(e.sender.id, sid);
    if (h) {
      if (typeof data === 'string') pushEarly(h, sid, data, data.length);
      return;
    }
    if (state.client && subs.get(e.sender.id)?.has(sid)) writeIn(state.client, sid, data);
  });
  // A snapshot (t38) and an element description (t39) from a page go into the terminal of an agent that understands a picture by its path (pics in the catalogue, t416),
  // inside the paste brackets, and Enter is not pressed. During a connection (t446) they go into the same queue as keystrokes: the agent check and the write each in their turn.
  serveTerminals('term:paste', async (e, { sid, text, mode }) => {
    if (!sender.allowed(e, 'term:paste')) return false;
    const h = queueOf(e.sender.id, sid);
    if (h)
      return new Promise((done) => {
        if (!pushEarly(h, sid, { text, mode, done }, String(text).length)) done(false);
      });
    if (!state.client || !subs.get(e.sender.id)?.has(sid)) return false;
    return pasteIn(e.sender, sid, text, mode);
  });
  // The picture "[Image #N]" from a Claude tab's conversation (t1148): the conversation number is at the daemon, and the window knows only the sid.
  // If it is not Claude, there is no daemon, or there is no number, { missing: true }, and the window writes "picture not found".
  serveTerminals('term:image', async (e, { sid, n }) => {
    if (!sender.allowed(e, 'term:image')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p || typeof sid !== 'string') return { missing: true };
    const s = await liveOf(await daemon(), p.id, sid);
    const id = s && s.meta && s.meta.claudeSessionId;
    return id ? claudeImages.imageOf(id, Number(n)) : { missing: true };
  });
  // The size during a connection (t446): only the last one accumulates, and it goes after the typing queue.
  ipc.serveRaw('term:resize', (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:resize')) return;
    const h = queueOf(e.sender.id, sid);
    if (h) {
      h.size = { cols, rows };
      return;
    }
    if (state.client && subs.get(e.sender.id)?.has(sid)) state.client.send('resize', { sid, cols, rows });
  });
}

/** For internal use, for check t89: how many entries are in exits. */
export const exitsSize = () => exits.size;
/** For internal use, for check t117: how many entries are in notices. */
export const noticesSize = () => notices.size;

export {
  KINDS,
  resumeIdOf,
  onState,
  openFromPlugin,
  openAutoContinue,
  openLinkTerminal,
  readTab,
  writeTab,
  projectTabs,
};
