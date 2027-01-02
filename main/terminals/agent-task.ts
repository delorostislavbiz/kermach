import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as agents from '../agents.ts';
import * as ipc from '../ipc/adapter.ts';
import * as projectWindow from '../project-window.ts';
import { kindOf } from '../tab-look.ts';
import * as tabs from '../tabs.ts';
import { readTab, writeTab, daemon, projectSessions, openFromPlugin } from './service.ts';
import { state, typingIn, type Ctx, choosing, subs } from './state.ts';
import { TASK_MARK, HAND_MARK, titleOf, pick } from './tab-view.ts';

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
export function searchOpen(plain: string) {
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
export function pickOpen(plain: string) {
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
    stateOf = require('../../plugins/roadmap/main').enterStateOf;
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
    return require('../../plugins/roadmap/main').fieldOfAnsi(ansi);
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
