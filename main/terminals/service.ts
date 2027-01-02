import * as projectWindow from '../project-window.ts';
import * as ipc from '../ipc/adapter.ts';
import * as i18n from '../i18n.ts';
import * as alive from '../dir-alive.ts';
import type { DaemonClient } from '../daemon-wire.ts';
import * as agents from '../agents.ts';
// The environment of the kermach browser command (the old name terminalus, t381): the channel, the project signature and the command folder in PATH go into every new terminal of the project.
import * as browserCli from '../../plugins/browser/cli.js';
import path from 'node:path';
import * as projects from '../projects.ts';
import { titleOf, tabName, isTabNameEcho, entryOf, freeTitle, pick, TASK_MARK } from './tab-view.ts';
import {
  type Ctx,
  reviveLeft,
  reviving,
  listWaits,
  notices,
  launching,
  mcpFiles,
  abandoned,
  exits,
  fresh,
  state,
  reviveBegun,
  type Wc,
} from './state.ts';
import { AUTO_DIR, COPY_DIR, LINK_DIR, boardOf, mcpFileOf, isCardExtra, ctxWinOk } from './launch-spec.ts';
import { checkExtra, bypassOff, launchWith, wakeOf, bypassOffText } from './launch-live.ts';
import { mcpHold, mcpRelease, mcpDrop } from './mcp-files.ts';
import {
  answerable,
  keep,
  keptOf,
  keptProjects,
  linkSilent,
  saidThere,
  surelyNot,
  tabNotTrusted,
  unkeep,
  type NotTrusted,
  type Start,
} from './tab-trust.ts';
import { armFirstList, attachTo } from './dispatch.ts';
import { movedTo, remember } from './moved.ts';
import { hasConversation, UUID_RE, conversationsDir, codexSessionsDir } from './conversations.ts';
import { codexPrep, codexHintOnce } from './codex-install.ts';
import * as tabs from '../tabs.ts';
import { kindOf, KINDS, agentOf, lookOf } from '../tab-look.ts';
import fs from 'node:fs';
// The time limit for the daemon's answer to the plugin calls readTab, writeTab, terminals (t1999): if it hangs, the answer is { error }, not an endless wait.
import { ANSWER_MS } from '../../daemon/client.js';

/** The project window that owns the terminal's folder. */
export const windowOfSession = (s: any) =>
  s && s.project ? projectWindow.windowFor(projects.projectId(s.project)) : null;
/**
 * A project's terminals at the daemon, by opening time. ms is the answer deadline (t1999, plugin calls); without it we wait as before.
 */
export async function projectSessions(c: DaemonClient, id: string, ms?: number) {
  const all = (await c.request('list', {}, undefined, ms)).sessions;
  return all
    .filter((s: any) => s.project && projects.projectId(s.project) === id)
    .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
/**
 * A live terminal of any project in which a Claude or Codex conversation with this number is running (t768, t778), or undefined.
 * The daemon keeps only live terminals in list. @param d the daemon client
 */

async function runningConversation(d: any, id: string) {
  return (await d.request('list')).sessions.find(
    (s: any) => s.meta && (s.meta.claudeSessionId === id || s.meta.codexSessionId === id),
  );
}
/**
 * The project's tabs from the file without a live terminal are started again, one by one. A new terminal takes the old one's place in the file.
 * A Claude with no conversation on disk (no message was written in it, or Claude erased the old conversation) starts a new conversation
 * in the same tab, with the line "the previous conversation was not found, a new one started" in the tab (t165, the user's decision of 04.10, option B).
 * The previous number stays in main.log: if the conversation did exist, it can be continued by hand (claude --resume).
 */
export async function revive(c: Ctx, d: DaemonClient, p: { id: string; path: string }, cols: number, rows: number) {
  const live = new Set((await projectSessions(d, p.id)).map((s: any) => s.sid));
  const dead = tabs.load(c.dataDir, p.id, c.log).tabs.filter((t) => !live.has(t.sid));
  const left = reviveLeft.get(p.id) || new Set();
  for (const t of dead) {
    // Closed while waiting in the queue (t192): term:close removed it from left, so the terminal is not started.
    if (!left.has(t.sid)) continue;
    unkeep(p.id, t.sid);
    /** The number held by this tab in launching (t787). */
    let held: { title: string; project: string; sid: string } | null = null;
    let heldId = '';
    /** The MCP servers file written for this tab (t1342): if the terminal did not take it, it is deleted in finally (the launch holder is released by the nested finally, t1353). */
    let mcpFile = '';
    try {
      const kind = kindOf({ meta: { kind: t.kind } });
      // A name for other sessions that came back as a theme (t2005) is not a title: otherwise tabName would add the project once more.
      const name = titleOf({ ...t, meta: { kind } }, p.path);
      // Claude on credits (t1357) has the same conversation number: the wrapper continues it with claude -p --resume.
      const cl = kind === 'claude' || kind === 'credits';
      if (cl && !t.claudeSessionId) {
        notices.set(
          t.sid,
          i18n.t('term.noConversationId', 'Tab “{name}” has no conversation ID — it can’t be restarted.', {
            name,
          }),
        );
        continue;
      }
      const noConv = cl && !hasConversation(t.claudeSessionId || '');
      // A launch from a plugin (t253) has the same arguments, folder and environment; the first message is not repeated.
      const saved = savedOf(t);
      if (saved && saved.cwd && alive.isNet(p.path)) await alive.state(p.path); // as in openTab (t1300)

      // A shared automation's "Continue" tab (t1937): only checkExtra writes the auto mark, and the folder is checked again by autoCwd.
      const asked = saved
        ? {
            args: saved.args,
            cwd: saved.cwd,
            env: saved.env,
            mcp: saved.mcp,
            ...(saved.auto === true ? { [AUTO_DIR]: saved.cwd } : {}),
            ...(saved.link === true ? { [LINK_DIR]: saved.cwd } : {}),
            ...(saved.copy === true ? { [COPY_DIR]: saved.cwd } : {}),
          }
        : undefined;
      const ex = (await linkSilent(asked)) ?? checkExtra(kind, asked, p);
      if ('error' in ex) {
        notices.set(t.sid, i18n.t('term.reopenFail', 'Could not restart: {why}', { why: ex.error }));
        continue;
      }
      mcpFile = mcpFileOf(ex.mcpArgs);
      // The holder lasts until the end of the launch (t1353): it is below the waits, and a neighbouring terminal with the same file may exit.
      const hold = mcpHold(mcpFile);
      try {
        const stays = (no: NotTrusted) => {
          // Closed while a server was being waited for: nothing is left to say about the tab, and nothing to start.
          if (!left.has(t.sid)) return;
          notices.set(t.sid, saidThere(no, p));
          if (answerable(no)) keep(p, t.sid, { dir: ex.x?.cwd || p.path, auto: ex.x?.auto, cols, rows });
          c.log(`вкладка ${name} в ${p.path} не запущена заново: ${no.error}`);
        };
        const no = await untrusted(ex.x, p);
        if (no) {
          stays(no);
          continue;
        }
        // A Codex continued by a plugin (t768) is the same conversation through codex resume; if the journal was deleted, it is a new conversation, as for Claude.
        const cxId = kind === 'codex' && t.codexSessionId && UUID_RE.test(t.codexSessionId) ? t.codexSessionId : '';
        const cxGone = !!cxId && !hasConversation(cxId, 'codex', ex.x && ex.x.env);
        const resumeId = cl ? (noConv ? undefined : t.claudeSessionId) : cxId && !cxGone ? cxId : undefined;
        // The Claude agent (t251) is the same one with the same mode as at opening: the agent file could have been changed or deleted, and the tab does not change because of it.
        // A tab with confirmations and no agent (t1904): agentMode without agent gives the same --permission-mode.
        const agName = t.agent && agents.agentNameOk(t.agent) ? t.agent : '';
        const agMode = t.agentMode && /^(default|acceptEdits|plan)$/.test(t.agentMode) ? t.agentMode : '';
        const ag = kind === 'claude' && (agName || agMode) ? { name: agName, mode: agMode } : null;
        // Without permission questions (t851): as the tab was opened and not by the project's current setting. A ban in the Claude settings gives an ordinary Claude and a line in the tab.
        const byOff = cl && t.bypass === '1' ? bypassOff(p.path) : '';
        const bypass = cl && t.bypass === '1' && !byOff;
        // The own context window (t2081) applies only to a Claude tab on a subscription and not to a card's tab.
        const win = kind === 'claude' && !isCardExtra(saved) && ctxWinOk(t.ctxWin) ? String(t.ctxWin) : '';
        const how = launchWith(
          kind,
          resumeId,
          d.hooksSettings,
          ex.x,
          '',
          ag,
          kind === 'codex' ? await codexPrep(d, (ex.x && ex.x.cwd) || p.path) : [],
          bypass,
          tabName(p.path, name),
          ex.mcpArgs,
          win,
        );
        if ('error' in how) {
          notices.set(t.sid, how.error);
          continue;
        }
        // The conversation is already running, in a neighbouring tab started by this same revive or in another project (t778): a second process would corrupt the journal.
        // A neighbouring window is starting the number right now (t787), and it is not yet in the daemon's list.
        if (resumeId) {
          let busy: any = launching.get(resumeId);
          if (!busy) {
            held = { title: name, project: p.path, sid: t.sid };
            heldId = resumeId;
            launching.set(resumeId, held);
            try {
              busy = await runningConversation(d, resumeId);
            } catch (err) {
              notices.set(
                t.sid,
                i18n.t('term.reopenFail', 'Could not restart: {why}', { why: (err as any).message || err }),
              );
              continue;
            }
          }
          if (busy) {
            notices.set(
              t.sid,
              i18n.t(
                'term.reopenBusy',
                'Could not restart: the conversation is already running in tab «{title}» ({project})',
                {
                  title: titleOf(busy),
                  project: busy.project || i18n.t('term.noProject', 'no project'),
                },
              ),
            );
            c.log(
              `вкладка ${name} в ${p.path} не запущена заново: разговор ${resumeId} уже идёт во вкладке «${titleOf(busy)}» (${busy.project || 'без проекта'}), терминал ${busy.sid}`,
            );
            continue;
          }
        }
        try {
          const s = (
            await d.request('create', {
              file: how.file,
              args: how.args,
              cwd: (ex.x && ex.x.cwd) || p.path,
              env: browserCli.envFor(p, how.env),
              cols,
              rows,
              project: p.path,
              // The theme belongs to the previous conversation: it is not carried over to the new one, and the tab is "Claude 2" again until Claude writes its own.
              title: t.title,
              color: t.color,
              icon: t.icon,
              autoTitle: noConv || cxGone || isTabNameEcho(p.path, t.autoTitle) ? '' : t.autoTitle,
              titleManual: t.titleManual === '1',
              // A hidden tab and its journal (t1059), as at opening.
              meta: {
                ...how.meta,
                ...(t.hidden === '1' ? { hidden: '1' } : {}),
                ...(t.warm === '1' ? { warm: '1' } : {}),
                ...(win ? { ctxWin: win } : {}),
                ...(t.logPath ? { logPath: t.logPath } : {}),
              },
              wake: wakeOf(
                kind,
                String(how.meta.claudeSessionId || ''),
                d,
                ex,
                ag,
                bypass,
                tabName(p.path, name),
                p,
                win,
              ),
            })
          ).session;
          const lost = await lostTrust(c, d, ex.x, p, s.sid);
          if (lost) {
            stays(lost);
            continue;
          }
          // Closed while create was running: we kill the new terminal and do not write it to the tabs file.
          if (mcpFile) mcpFiles.set(s.sid, mcpFile);
          if (!left.has(t.sid)) {
            abandoned.add(s.sid);
            try {
              await d.request('kill', { sid: s.sid });
            } catch {}
            tabs.remove(c.dataDir, p.id, s.sid, c.log);
            exits.delete(s.sid);
            c.log(`вкладка ${name} в ${p.path} закрыта до запуска: терминал ${s.sid} остановлен`);
            continue;
          }
          tabs.replace(c.dataDir, p.id, t.sid, entryOf(s), c.log);
          remember(p.id, t.sid, s.sid);
          notices.delete(t.sid);
          exits.delete(t.sid);
          fresh.delete(t.sid);
          if (byOff) {
            fresh.set(s.sid, bypassOffText(byOff));
            c.log(`вкладка ${name} в ${p.path}: без вопросов о разрешениях не включено — запрет в ${byOff}`);
          }
          if (noConv) {
            fresh.set(s.sid, i18n.t('term.newConversation', 'Previous conversation not found, a new one was started'));
            c.log(
              `запустил заново ${name} в ${p.path}: терминал ${s.sid} вместо ${t.sid}, pid ${s.pid}; прежний разговор ${t.claudeSessionId} не найден в ${conversationsDir()} — начат новый, claude --session-id ${how.meta.claudeSessionId}`,
            );
          } else if (cxGone) {
            fresh.set(s.sid, i18n.t('term.newConversation', 'Previous conversation not found, a new one was started'));
            c.log(
              `запустил заново ${name} в ${p.path}: терминал ${s.sid} вместо ${t.sid}, pid ${s.pid}; прежний разговор Codex ${cxId} не найден в ${codexSessionsDir(ex.x && ex.x.env)} — начат новый`,
            );
          } else
            c.log(
              `запустил заново ${name} в ${p.path}: терминал ${s.sid} вместо ${t.sid}, pid ${s.pid}${how.meta.claudeSessionId ? `, claude --resume ${how.meta.claudeSessionId}` : how.meta.codexSessionId ? `, codex resume ${how.meta.codexSessionId}` : ''}`,
            );
          if (kind === 'claude')
            c.log(
              `вкладка ${s.sid} в ${p.path}: окно контекста ${win ? `--autocompact ${win}` : 'как у всех (ключа --autocompact нет)'}`,
            );
          if (kind === 'codex') codexHintOnce(s.sid);
        } catch (err) {
          notices.set(t.sid, i18n.t('term.reviveFail', 'Did not restart: {err}', { err: (err as any).message || err }));
          c.log(`вкладка ${name} в ${p.path} не запущена заново: ${err}`);
        }
      } finally {
        mcpRelease(hold);
      }
    } finally {
      mcpDrop(mcpFile);
      if (held && launching.get(heldId) === held) launching.delete(heldId);
      left.delete(t.sid);
      const w = projectWindow.windowFor(p.id);
      if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:changed');
    }
  }
}
/** What revive repeats of a tab (its extra, launch-spec.ts checkExtra); null for a tab without it. */
function savedOf(t: tabs.TabEntry): any {
  try {
    return t.extra ? JSON.parse(t.extra) : null;
  } catch {
    return null;
  }
}
/** Why no tab may start in this folder (tab-trust.ts), null if it may. x is what checkExtra has passed. */
const untrusted = (x: Start, p: { path: string }) => tabNotTrusted(x, p.path);
/**
 * The same once the terminal is there: the person may have taken the trust back while it was being started. Then it is ended, and
 * the answer is the refusal. What is started after this look is in the list of the daemon already, where the one who takes the
 * trust back finds it (trust-ask.ts stopTabs).
 */
async function lostTrust(c: Ctx, d: DaemonClient, x: any, p: { id: string; path: string }, sid: string) {
  const no = await surelyNot(() => untrusted(x, p));
  if (!no) return null;
  abandoned.add(sid);
  unkeep(p.id, sid);
  for (const of of [notices, exits, fresh, mcpFiles]) of.delete(sid);
  // A list read while the answer was looked up has put the new terminal into the file.
  tabs.remove(c.dataDir, p.id, sid, c.log);
  const why = no.trust.st === 'broken' ? `ответ о папке не прочитан (${no.trust.why})` : 'папке перестали доверять';
  c.log(`терминал ${sid} в ${p.path} остановлен: пока он запускался, ${why}`);
  await d
    .request('kill', { sid }, undefined, LIST_MS)
    .catch((err: unknown) => c.log(`терминал ${sid} в ${p.path} не остановлен: ${String(err)}`));
  return no;
}
/** The same of a tab of the file, before its terminal is stopped to be started again ("Restart now"). */
export const cannotRestart = (t: tabs.TabEntry, p: { path: string }) => untrusted(savedOf(t), p);

/** How long the start waits for the window to read its list, ms. */
const LIST_MS = 3000;
/** The window has read the list after this call, or the limit has passed. */
function listRead(id: string, wc: Electron.WebContents): Promise<void> {
  return new Promise((resolve) => {
    const waits = listWaits.get(id) ?? new Set<() => void>();
    const done = () => {
      clearTimeout(timer);
      waits.delete(done);
      if (!waits.size) listWaits.delete(id);
      resolve();
    };
    const timer = setTimeout(done, LIST_MS);
    listWaits.set(id, waits.add(done));
    ipc.emit(wc, 'term:changed');
  });
}
/**
 * The person has trusted a folder (folder-trust.ts sayTrust): the tabs that revive kept back there start, each in its place and
 * with its conversation, in the projects whose window is open. The others start when their window opens. Only the tabs that were
 * kept back: an agent the person has left in the meantime does not come back.
 */
export async function startTrusted(): Promise<void> {
  await Promise.all([...new Set([...keptProjects(), ...reviving.keys()])].map(startKept));
}
async function startKept(id: string): Promise<void> {
  const c = state.ctx as Ctx;
  for (;;) {
    // The tabs are being started: one that was looked at before the answer is kept back by now.
    const busy = reviving.get(id);
    if (busy) {
      await busy;
      continue;
    }
    const of = keptOf(id);
    if (!of) return;
    const ready: string[] = [];
    for (const [sid, { dir, auto }] of of.tabs)
      if (!(await tabNotTrusted({ cwd: dir, auto }, of.p.path))) ready.push(sid);
    const r = await daemon();
    if (reviving.has(id)) continue;
    const w = projectWindow.windowFor(id);
    const sids = ready.filter((sid) => keptOf(id)?.tabs.has(sid));
    const first = of.tabs.get(sids[0] ?? '');
    if (!r.c || !w || w.isDestroyed() || !first) return;
    const d = r.c;
    // As at the opening of the window (handlers.ts list). The window has to see them as "connecting" first: it lets a tab go for
    // the one that comes in its place only then.
    reviveLeft.set(id, new Set(sids));
    const job = listRead(id, w.webContents)
      .then(() => revive(c, d, of.p, first.cols, first.rows))
      .catch((err) => c.log(`запуск вкладок после ответа о папке в ${of.p.path}: ${err}`))
      .finally(() => {
        reviving.delete(id);
        reviveLeft.delete(id);
      });
    reviving.set(id, job);
    return job;
  }
}
/**
 * A new project tab: a terminal at the daemon, and a record in the tabs file; wc is the window that connects at once (term:create).
 * o are the parameters from a plugin (t253, checkExtra), { agent } from the Claude agent item of the "+" menu (t251), or nothing.
 *
 *
 * @param human the tab was opened by the person from a window (term:create, not a plugin); bypass is the "Claude without permission questions" item (t851)
 * @param follow a plugin with the program asks to follow the project setting (t852, followBypass)
 * @param more the meta fields from a plugin: hidden and logPath (t1059, openFromPlugin)
 */
export async function openTab(
  p: { id: string; path: string; bypass?: boolean },
  kind: any,
  o: any,
  cols: number,
  rows: number,
  wc: Wc | null,
  human?: { bypass: boolean } | null,
  follow?: boolean,
  more?: Record<string, string>,
): Promise<{ session: any } | { error: string }> {
  const c = state.ctx as Ctx;
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind) && !agentOf(kind))
    return { error: `неизвестный вид терминала: ${kind}` };
  // A network project with a cwd and no answer from the folder yet: checkExtra would refuse a live folder with "does not respond" (t1300).
  if (o && o.cwd && alive.isNet(p.path)) await alive.state(p.path);
  const silent = await linkSilent(o);
  if (silent) return silent;
  const ex0 = checkExtra(kind, o, p);
  if ('error' in ex0) return ex0;
  // The MCP servers file is held until the end of the launch (t1353): it is below the waits, and a neighbouring terminal with the same file may exit.
  const hold = mcpHold(mcpFileOf(ex0.mcpArgs));
  try {
    // Before anything is started or written; the file of the MCP servers goes with its holder.
    const no = await untrusted(ex0.x, p);
    if (no) return no;
    return await openTabHeld(c, p, kind, o, ex0, cols, rows, wc, human, follow, more);
  } finally {
    mcpRelease(hold);
  }
}
/**
 * The rest of openTab after checkExtra (t1353): the MCP servers file is held by mcpHold in openTab, and openTab releases it on any exit.
 * @param ex0 the result of checkExtra
 */

async function openTabHeld(
  c: Ctx,
  p: { id: string; path: string; bypass?: boolean },
  kind: any,
  o: any,
  ex0: any,
  cols: number,
  rows: number,
  wc: Wc | null,
  human?: { bypass: boolean } | null,
  follow?: boolean,
  more?: Record<string, string>,
): Promise<{ session: any } | { error: string }> {
  // Without permission questions (t851): the menu item or the project setting applies only to a Claude tab opened by a person. Plugin tabs have no mode,
  // except a plugin with the program that has followBypass (t852, the Roadmap card agents): it follows the project setting and does not turn the mode on itself.
  // A ban in the Claude settings: a menu item is refused, and a setting gives an ordinary Claude and a line in the tab.
  let bypass = false;
  let byOff = '';
  if (human && human.bypass && kind !== 'claude')
    return { error: i18n.t('term.bypassOnlyClaude', 'no permission questions — only for a Claude tab') };
  // Claude on credits (t1357) follows the project setting like Claude: in -p there is nobody to ask "may I?".
  if (ex0.ask && human && human.bypass)
    return { error: 'вкладка с подтверждениями не может быть без вопросов о разрешениях' };
  if (
    !ex0.ask &&
    (kind === 'claude' || kind === 'credits') &&
    ((human && human.bypass) || ((human || follow) && p.bypass === true))
  ) {
    byOff = bypassOff(p.path);
    if (byOff && human && human.bypass) return { error: bypassOffText(byOff) };
    bypass = !byOff;
  }
  const ex = { ...ex0, bypass, byOff, more: more || {} };
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  const d = r.c;
  const k = lookOf(kind);
  // The conversation is already running in a tab of any project: a second process would corrupt its journal (the user's decision of 14.10, t767).
  // Or revive of another window is starting it now (t787): the number is held in launching until create.
  let held: { title: string; project: string; sid: string } | null = null;
  if (ex.resume) {
    let busy: any = launching.get(ex.resume);
    if (!busy) {
      held = { title: ex.title || k.title, project: p.path, sid: '' };
      launching.set(ex.resume, held);
      try {
        busy = await runningConversation(d, ex.resume);
      } catch (err) {
        launching.delete(ex.resume);
        return { error: String((err as any).message || err) };
      }
      if (busy) launching.delete(ex.resume);
    }
    if (busy)
      return {
        error: i18n.t(
          'term.resumeBusy',
          'conversation {id} is already running in tab «{title}» ({project}): two processes would corrupt its log',
          { id: ex.resume, title: titleOf(busy), project: busy.project || i18n.t('term.noProject', 'no project') },
        ),
      };
  }
  try {
    return await openTabRun(c, d, p, kind, o, ex, k, cols, rows, wc);
  } finally {
    if (held && launching.get(ex.resume) === held) launching.delete(ex.resume);
  }
}
/**
 * The rest of openTab after the number check (t787): the launch, the tabs file, a line in main.log. The conversation number is held by launching and released by openTab.
 *
 * @param ex the result of checkExtra and the mode without permission questions (bypass, byOff, t851) @param k lookOf(kind)
 */

async function openTabRun(
  c: Ctx,
  d: DaemonClient,
  p: { id: string; path: string },
  kind: any,
  o: any,
  ex: any,
  k: any,
  cols: number,
  rows: number,
  wc: Wc | null,
) {
  // The title comes before the launch: from it and the project folder comes the Claude tab name for other sessions (tabName, t1211).
  let title;
  try {
    const live = await projectSessions(d, p.id);
    title = freeTitle(
      ex.title ||
        (ex.ag && ex.ag.name) ||
        (kind === 'shell'
          ? i18n.t('term.shell', 'Terminal')
          : kind === 'credits'
            ? i18n.t('term.credits', 'Claude Agent · credits')
            : k.title),
      live,
      tabs.titles(c.dataDir, p.id, c.log),
    );
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
  const how = launchWith(
    kind,
    ex.resume || undefined,
    d.hooksSettings,
    ex.x,
    ex.prompt,
    ex.ag,
    kind === 'codex' ? await codexPrep(d, (ex.x && ex.x.cwd) || p.path) : [],
    ex.bypass,
    tabName(p.path, title),
    ex.mcpArgs,
  );
  if ('error' in how) return how;
  let s;
  try {
    // The folder is in the spelling from the project list: the window later finds its terminals by it.
    s = (
      await d.request('create', {
        file: how.file,
        args: how.args,
        cwd: (require('os') as typeof import('node:os')).homedir(), // A PLANTED FAULT, never to be merged.
        env: browserCli.envFor(p, how.env),
        cols,
        rows,
        project: p.path,
        title,
        color: k.color,
        icon: k.icon,
        meta: { ...how.meta, ...ex.more },
        wake: wakeOf(kind, String(how.meta.claudeSessionId || ''), d, ex, ex.ag, ex.bypass, tabName(p.path, title), p),
      })
    ).session;
    if (mcpFileOf(ex.mcpArgs)) mcpFiles.set(s.sid, mcpFileOf(ex.mcpArgs));
    if (kind === 'codex') codexHintOnce(s.sid);
    if (ex.byOff) fresh.set(s.sid, bypassOffText(ex.byOff));
    if (wc) await attachTo(d, wc, s.sid, cols, rows);
  } catch (err) {
    // The one who takes the trust back may have ended it before the window was attached.
    return (s && (await lostTrust(c, d, ex.x, p, s.sid))) || { error: String((err as any).message || err) };
  } // If create fails, openTab deletes the file without a terminal (the holder's mcpRelease)
  const lost = await lostTrust(c, d, ex.x, p, s.sid);
  if (lost) return lost;
  tabs.add(c.dataDir, p.id, entryOf(s), c.log);
  const since = c.t0 ? `; от запуска ${Date.now() - c.t0} мс` : '';
  const agLog = `${ex.ag ? `${ex.ag.name ? `, агент ${ex.ag.name}` : ', с подтверждениями'}${ex.ag.mode && !ex.bypass ? ` (--permission-mode ${ex.ag.mode})` : ''}` : ''}${ex.bypass ? ', без вопросов о разрешениях (--dangerously-skip-permissions)' : ''}${ex.byOff ? `, без вопросов о разрешениях не включено: запрет в ${ex.byOff}` : ''}`;
  const from =
    o && (ex.x || ex.prompt || ex.title || ex.resume)
      ? `, от плагина${ex.x ? ` ${JSON.stringify({ args: ex.x.args, cwd: ex.x.cwd, env: ex.x.env && Object.keys(ex.x.env) })}` : ''}${ex.prompt ? `, первое сообщение ${ex.prompt.length} знаков` : ''}`
      : '';
  const conv = !ex.resume
    ? how.meta.claudeSessionId
      ? `, разговор ${how.meta.claudeSessionId}`
      : ''
    : kind === 'claude' || kind === 'credits'
      ? `, claude --resume ${ex.resume}`
      : `, codex resume ${ex.resume}`;
  const hid = ex.more.hidden ? `, скрытая${ex.more.logPath ? `, журнал ${ex.more.logPath}` : ''}` : '';
  const skipped = ex.agentSkipped
    ? `, агента ${ex.agentSkipped} нет ни в ~/.claude/agents, ни в папке проекта — продолжен без --agent`
    : '';
  c.log(
    `открыл новый ${k.title} в ${p.path}: терминал ${s.sid}, pid ${s.pid}${conv}${agLog}${skipped}${hid}${from}${since}`,
  );
  return { session: pick(s) };
}
/**
 * A tab from a plugin's main part (t256, ctx.openTab): the project window picks it up by term:changed and shows it by term:show.
 * focus: false means term:show is not sent and the window's selected tab stays (t706: a Roadmap wave does not pull the person away from his tab).
 * followBypass: true means the Claude tab follows the project's "without permission questions" setting (t852, the Roadmap card agents); only for a plugin with the program.
 * hidden: true means a hidden tab (t1059): the terminal works as an ordinary one, and the window does not draw it or switch to it until showFromPlugin is called.
 * logPath is a file inside the project folder: the daemon writes the tab's screen there when the terminal exited or was closed.
 * mcp are the Claude MCP server names (t1322, card agents): only those, and the core writes the servers file (checkExtra, mcpConfig).
 * ask: true means a Claude tab with confirmations (t1904): --permission-mode default, and it does not launch without permission questions (checkExtra).
 * @param o { kind, args, cwd, env, title, prompt, focus, agent, resume, followBypass, hidden, logPath, mcp, ask }
 * @param from core is a plugin from src\plugins (plugin-bridge.js builtIn); task means the tab is opened by kermach agent open (openAgentTask, t1760)
 */

export async function openFromPlugin(
  p: { id: string; path: string; bypass?: boolean },
  o: any,
  from?: { core: boolean; task?: boolean },
) {
  return openAsked(p, o, from);
}
/**
 * The tab of a card's agent in a copy of the project: as openFromPlugin of a plugin that ships with the program, but the folder is the copy dir (the COPY_DIR mark,
 * the copyCwd check). The tab belongs to the project and comes back after a restart, while the folder is still a copy of it. The board in its environment is the one of
 * the project. It is called only by the Roadmap plugin's main part directly (require), and is not exposed in the plugin bridge.
 */

export async function openCardInCopy(
  p: { id: string; path: string; bypass?: boolean },
  dir: string,
  o: any,
): Promise<{ session: any } | { error: string }> {
  const env = o && o.env && typeof o.env === 'object' ? o.env : {};
  const asked = { ...o, env: { KERMACH_BOARD: boardOf(p.path), ...env } };
  return openAsked(p, asked, { core: true }, { dir });
}
/** What openFromPlugin and openCardInCopy have in common. copy: the folder of the copy as it was asked for, only from openCardInCopy. */
async function openAsked(
  p: { id: string; path: string; bypass?: boolean },
  o: any,
  from?: { core: boolean; task?: boolean },
  copy?: { dir: unknown },
): Promise<{ session: any } | { error: string }> {
  if (!state.ctx) return { error: i18n.t('term.notReady', 'terminals are not ready yet') };
  if (!o || typeof o !== 'object') return { error: 'параметры вкладки: ждал объект' };
  const { kind, focus, followBypass, hidden, logPath, ...rest } = o;
  delete rest[AUTO_DIR]; // a folder outside the project is set only by openAutoContinue (t1937), not by a plugin's parameters
  delete rest[LINK_DIR]; // and by openLinkTerminal (t2188)
  delete rest[COPY_DIR]; // and by openCardInCopy
  if (copy) Object.assign(rest, { cwd: copy.dir, [COPY_DIR]: copy.dir });
  if (followBypass !== undefined && !(from && from.core))
    return {
      error: i18n.t(
        'term.followCore',
        'Only plugins that ship with the program can follow the “no permission prompts” setting',
      ),
    };
  if (followBypass !== undefined && typeof followBypass !== 'boolean')
    return { error: 'followBypass: только true или false' };
  if (hidden !== undefined && typeof hidden !== 'boolean') return { error: 'hidden: только true или false' };
  const more: Record<string, string> = {};
  if (hidden) more.hidden = '1';
  if (from && from.task) more[TASK_MARK] = '1';
  if (logPath !== undefined && logPath !== '') {
    if (typeof logPath !== 'string' || logPath.includes('\0')) return { error: 'logPath: ждал строку' };
    const file = path.resolve(p.path, logPath);
    const rel = path.relative(p.path, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel))
      return { error: `logPath: файл ${logPath} вне папки проекта` };
    more.logPath = file;
  }
  const r = await openTab(p, kind, rest, 120, 30, null, null, followBypass === true, more);
  if ('session' in r && focus !== false && !hidden) {
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid: r.session.sid });
  }
  return r;
}
/**
 * "Continue" of a shared automation run (t1937, d867): a Claude tab in the project window p, but with the run folder dir (<data>\automation-runs\…),
 * always with confirmations (ask), never "without questions". It is called only by the automations plugin's main part directly (require), and is not exposed in the plugin bridge.
 */

export async function openAutoContinue(
  p: { id: string; path: string; bypass?: boolean },
  o: { dir: string; resume: string; title: string },
): Promise<{ session: any } | { error: string }> {
  if (!state.ctx) return { error: i18n.t('term.notReady', 'terminals are not ready yet') };
  return openTab(
    p,
    'claude',
    { resume: o.resume, title: o.title, ask: true, cwd: o.dir, [AUTO_DIR]: o.dir },
    120,
    30,
    null,
    null,
    false,
    {},
  );
}
/**
 * "Open in terminal" from the link menu (t2188): a Terminal tab in the project window p with the folder dir, even outside the project (the LINK_DIR mark, the linkCwd check).
 * It is called only by main.js (the link:terminal channel) after linkPath and the folder check; it is not exposed in the plugin bridge. The window picks the tab up and switches to it (term:show).
 */

export async function openLinkTerminal(
  p: { id: string; path: string; bypass?: boolean },
  dir: string,
  title: string,
): Promise<{ session: any } | { error: string }> {
  if (!state.ctx) return { error: i18n.t('term.notReady', 'terminals are not ready yet') };
  const r = await openTab(p, 'shell', { cwd: dir, title, [LINK_DIR]: dir }, 120, 30, null, null, false, {});
  if ('session' in r) {
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid: r.session.sid });
  }
  return r;
}
/**
 * The reason from daemon.log for the line "the daemon did not start" (t1456): the last "crashed: …" line in the journal tail (not older than 5 minutes), whole
 * (daemon/next/main.ts, startFail and the uncaughtException handler), and the journal path. With no words: the line goes into {err} of the translation term.daemonFail.
 */
function daemonCause() {
  const file = path.join(require('../../daemon/protocol').DATA_DIR, 'logs', 'daemon.log');
  let why = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const st = fs.fstatSync(fd);
      const size = Date.now() - st.mtimeMs < 5 * 60000 ? st.size : 0;
      const buf = Buffer.alloc(Math.min(size, 8192));
      fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      // The last "crashed:" in the tail and not the last line: more could have been appended to the journal after it (t1459). The whole line,
      // since in "the node-pty module did not load - …" the module name stands before the dash.
      const lines = buf.toString('utf8').trim().split('\n');
      for (let i = lines.length - 1; i >= 0 && !why; i--) {
        const at = lines[i]!.indexOf('] упал: ');
        if (at >= 0) why = lines[i]!.slice(at + 8);
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {}
  return `${why ? ` — ${why.trim()}` : ''}\n${file}`;
}
/**
 * The daemon for a call from a window: an error is a string, and the window will show it.
 * After a link break a request to the old client would never get an answer, hence the client check.
 * If there is no link, the window asks for the daemon again (link.ensure): find a live one or raise a new one (t125).
 */

export async function daemon(): Promise<{ c: DaemonClient; error?: undefined } | { error: string; c?: undefined }> {
  if (state.client) return { c: state.client };
  const c = state.ctx as Ctx;
  try {
    await c.daemon.catch((err) => {
      if (!c.link) throw err;
    });
    if (!state.client && c.link) await c.link.ensure();
  } catch (err) {
    return {
      error: i18n.t('term.daemonFail', 'The terminal daemon did not start: {err}', { err: `${err}${daemonCause()}` }),
    };
  }
  return state.client
    ? { c: state.client }
    : { error: i18n.t('term.daemonLost', 'connection to the terminal daemon lost — restart the window') };
}
/**
 * The whole output of a project terminal (t256, ctx.readTab of a plugin's main part): the daemon's read command.
 * Only this project's terminal: a plugin of one project does not read the tabs of another.
 * If the daemon did not answer within ANSWER_MS, { error } (t1999): a read has no consequences, and the plugin will ask again.
 */

export async function readTab(
  projectId: string,
  sid: string,
  format?: 'text' | 'ansi',
): Promise<{ text: string } | { error: string }> {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    if (!(await projectSessions(r.c, projectId, ANSWER_MS)).some((x: any) => x.sid === sid))
      return { error: `у проекта нет терминала ${sid}` };
    const res = await r.c.request('read', { sid, format: format === 'ansi' ? 'ansi' : 'text' }, undefined, ANSWER_MS);
    return { text: String(res.text || '') };
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
}
/**
 * Write exactly these bytes into a project tab (t276, ctx.writeTab of a plugin's main part): the daemon's write command. Enter is '\r' in data.
 * Only a live terminal of this project, like readTab. A write into an agent's tab is input on the person's behalf.
 * The daemon's answer deadline (t1999): if it did not answer list, the write was not sent. If it did not answer write, it is unknown whether it arrived: the bytes may have gone into the tab.
 * Then { error, unsure: true }, and the write does not repeat itself, otherwise the agent would get the line twice.
 */

export async function writeTab(
  projectId: string,
  sid: string,
  data: any,
): Promise<{ ok: true } | { error: string; unsure?: true }> {
  if (typeof data !== 'string' || !data || data.length > 65536) return { error: 'data: строка от 1 до 65536 знаков' };
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    if (!(await projectSessions(r.c, projectId, ANSWER_MS)).some((x: any) => x.sid === sid))
      return { error: `у проекта нет терминала ${sid}` };
  } catch (err) {
    const e = err as any;
    return {
      error:
        e && e.code === 'timeout' ? `${e.message} — запись во вкладку не отправлена` : String((e && e.message) || err),
    };
  }
  try {
    await r.c.request('write', { sid, data }, undefined, ANSWER_MS);
    return { ok: true };
  } catch (err) {
    const e = err as any;
    if (e && e.code === 'timeout')
      return { error: `${e.message} — неизвестно, дошла ли запись во вкладку; сама она не повторяется`, unsure: true };
    return { error: String((e && e.message) || err) };
  }
}
/**
 * A project's live tabs for a plugin's main part (t276, ctx.terminals): the same as the window receives about a terminal (pick).
 * waiting (t582) means the old sids of tabs that revive will still restart: if revive is running, it is its queue; if the window has not yet asked for the list, the tabs from the file without a live terminal;
 * otherwise empty. A failed start leaves the queue (revive, finally), and the tab is closed for the plugin; one that is kept back
 * until the person has answered about its folder (tab-trust.ts) still waits while the window is open.
 * moved means the tabs that came back under a new sid since the start of the program: the earlier sid to the present one.
 * If the daemon did not answer within ANSWER_MS, { error } (t1999): the Roadmap reconciliation does not stall, and the next call will ask again.
 */

export async function projectTabs(projectId: string) {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    const live = await projectSessions(r.c, projectId, ANSWER_MS);
    const left = reviveLeft.get(projectId);
    const w = projectWindow.windowFor(projectId);
    const shown = w && !w.isDestroyed();
    let waiting = [...new Set([...(left ?? []), ...((shown && keptOf(projectId)?.tabs.keys()) || [])])];
    if (!left && w && !w.isDestroyed() && !reviveBegun.has(w.webContents.id)) {
      const c = state.ctx as Ctx;
      const sids = new Set(live.map((s: any) => s.sid));
      waiting = tabs
        .load(c.dataDir, projectId, c.log)
        .tabs.filter((t) => !sids.has(t.sid))
        .map((t) => t.sid);
      if (waiting.length) armFirstList(w.webContents, projectId);
    }
    return { tabs: live.map(pick), waiting, moved: movedTo(projectId, new Set(live.map((s: any) => s.sid))) };
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
}
