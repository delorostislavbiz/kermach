import path from 'node:path';
import * as agents from '../agents.ts';
import * as i18n from '../i18n.ts';
import { isHushed } from '../sound.ts';
import { agentOf, lookOf, kindOf, KINDS, shownTitle } from '../tab-look.ts';
import { resumeIdOf } from './conversations.ts';
import { ctxWinOk, isCardExtra } from './launch-spec.ts';
import { notices, exits } from './state.ts';
import { waits, whyWaits } from './tab-trust.ts';

/** What the window receives about a terminal. state is a code from STATE_WORDS or ''; an old daemon does not know it and gives ''.
 * pics is the recipient of a snapshot and a page element: the agent understands a picture by its path (pics in the agents.js catalogue, t416). */
export function pick(s: any) {
  const k = lookOf(kindOf(s));
  const other = (a: unknown, b: string) => typeof a === 'string' && a !== '' && a.toLowerCase() !== b.toLowerCase();
  return {
    sid: s.sid,
    kind: kindOf(s),
    title: titleOf(s),
    color: s.color || k.color,
    icon: s.icon || k.icon,
    pid: s.pid,
    createdAt: s.createdAt,
    alive: true,
    state: String(s.state || ''),
    pics: agents.takesPics(kindOf(s)),
    // When the state last changed (ISO), the end of the last turn: the window counts from it how long the Claude cache is still alive (t2131, paintCache).
    stateAt: s.stateAt ? String(s.stateAt) : undefined,
    // The title given at opening (or by hand), without the Claude theme: revive carries it over while the sid changes, and a plugin recognises its tab by it (t568).
    ownTitle: String(s.title || ''),
    // The tab's conversation number (t768): the History plugin uses it to mark a conversation as "running in a tab". For Codex only on a continued tab:
    // a fresh Codex picks the number itself, and has no flag like --session-id.
    claudeSessionId: (s.meta && s.meta.claudeSessionId) || undefined,
    codexSessionId: (s.meta && s.meta.codexSessionId) || undefined,
    // grok and agy (t1194): the conversation number from the tab's arguments, which History uses to lead to the tab
    resumeId: resumeIdOf(s.meta) || undefined,
    // Without permission questions (t851): the window marks the tab with an icon.
    bypass: s.meta && s.meta.bypass === '1' ? true : undefined,
    // A hidden tab (t1059): the terminal lives, and the window does not draw it in the strip until a plugin says "show" (showFromPlugin).
    hidden: s.meta && s.meta.hidden ? true : undefined,
    // The Claude cache warm-up (t1795): the window draws an icon and a "turn off" menu item.
    warm: s.meta && s.meta.warm === '1' ? true : undefined,
    // The own context window (t2081): ctxWin is the set one, ctxRun is the one claude is running with now; if they differ, "will apply after a restart".
    // card means a Roadmap card's tab: its menu item is inactive. Only ctxWin goes to the tabs file (tabs.js FIELDS).
    ctxWin: s.meta && ctxWinOk(s.meta.ctxWin) ? String(s.meta.ctxWin) : undefined,
    ctxRun: s.meta && ctxWinOk(s.meta.ctxRun) ? String(s.meta.ctxRun) : undefined,
    card: s.meta && isCardExtra(s.meta.extra) ? true : undefined,
    // The last warm-up (t2046): sent or skipped, and why, as the ♨ icon and its hint. An old daemon does not send the field, and the icon is ordinary.
    warmLast:
      s.warmLast && (s.warmLast.how === 'sent' || s.warmLast.how === 'skip')
        ? { how: String(s.warmLast.how), why: String(s.warmLast.why || ''), at: Number(s.warmLast.at) || 0 }
        : undefined,
    // The last hook (t1133): the Roadmap plugin tells a permission request (PermissionRequest, tool and what being requested) from a question.
    hook:
      s.hook && s.hook.event
        ? { event: String(s.hook.event), tool: String(s.hook.tool || ''), what: String(s.hook.what || '') }
        : undefined,
    // A question as text at the end of the last answer (t1483, the daemon's askOf): the Roadmap plugin does not close such a tab (t1717). It does not go to the tabs file: entryOf.
    reply: s.reply && s.reply.ask ? { ask: String(s.reply.ask) } : undefined,
    // For the rule "who needs the person" (tab-need.ts): the turn ended and the tab was not opened since (t1470), and the question is with
    // the main session (t2125). Only when it is so, and not in the tabs file: entryOf.
    ...(s.unseen ? { unseen: true } : {}),
    ...(isHushed(s.sid) ? { hushed: true } : {}),
    // For the row of the list: the name of a system agent from the catalogue (the page knows Claude and Codex), and whether the colour or the
    // icon are not those of the kind. Not in the tabs file either.
    ...agentNameOf(kindOf(s)),
    ...(other(s.color, k.color) || other(s.icon, k.icon) ? { ownLook: true } : {}),
  };
}
/** The name of a system agent ('agent:<id>') as the window shows it; Claude, Codex and a plain terminal give none. */
const agentNameOf = (kind: string): { agentName?: string } => {
  const a = agentOf(kind);
  return a ? { agentName: String(a.title) } : {};
};
/**
 * What the window receives about a live terminal: pick, and an agent started by hand in a plain terminal (t406, agents.runningIn) as runs,
 * its icon and colour instead of the terminal icon. An icon and colour chosen by hand stay. It does not go to the tabs file: entryOf does that.
 */
export function pickLive(s: any) {
  const o = pick(s);
  const runs = o.kind === 'shell' ? agents.runningIn(s.sid) : '';
  if (!runs) return o;
  const k = lookOf(runs);
  return {
    ...o,
    runs,
    ...agentNameOf(runs),
    pics: agents.takesPics(runs),
    icon: o.icon === KINDS.shell.icon ? k.icon : o.icon,
    color: o.color === KINDS.shell.color ? k.color : o.color,
  };
}
/**
 * What the window receives about a tab from the file without a live terminal.
 * failed means revive could not start it (the reason is in notice): the window paints it "did not start" and not "finished" (t349).
 * @param dir the project folder
 */
export function pickSaved(t: import('../tabs.ts').TabEntry, dir: string) {
  // The project folder is for titleOf (t2005): the tabs file does not have it.
  const s = {
    ...t,
    project: dir,
    meta: {
      kind: t.kind,
      claudeSessionId: t.claudeSessionId,
      codexSessionId: t.codexSessionId,
      bypass: t.bypass,
      hidden: t.hidden,
      warm: t.warm,
      ctxWin: t.ctxWin,
    },
    pid: undefined,
  };
  return {
    ...pick(s),
    alive: false,
    failed: notices.has(t.sid),
    ...(notices.has(t.sid) && waits(t.sid) ? { why: whyWaits() } : {}),
    state: exits.get(t.sid) || 'exited',
    notice:
      notices.get(t.sid) ||
      i18n.t('term.notStarted', '{title} is not running — reopen the window', { title: titleOf(s) }),
  };
}
/** The same while a tab waits its turn in revive: the window draws it at once and replaces it with a live one when term:changed arrives (t192). */
export function pickConnecting(t: import('../tabs.ts').TabEntry, dir: string) {
  const { why: _why, ...saved } = pickSaved(t, dir);
  return {
    ...saved,
    connecting: true,
    failed: false,
    state: '',
    notice: i18n.t('term.connecting', 'connecting…'),
  };
}
/**
 * A tabs file record from a daemon terminal. The name is its own, not the displayed one: otherwise the Claude theme would settle in the file as the name,
 * and step 12 would launch the tab with it as a hand-set name.
 */
export const entryOf = (s: any) => ({
  ...pick(s),
  reply: undefined,
  unseen: undefined,
  hushed: undefined,
  agentName: undefined,
  ownLook: undefined,
  title: s.title || lookOf(kindOf(s)).title,
  // The name for other sessions (t2005) is not a theme: it is not written to the tabs file, and one corrupted before t2005 leaves the file.
  autoTitle: isTabNameEcho(s.project, s.autoTitle) ? undefined : s.autoTitle,
  titleManual: s.titleManual ? '1' : undefined,
  claudeSessionId: s.meta && s.meta.claudeSessionId,
  codexSessionId: s.meta && s.meta.codexSessionId,
  extra: s.meta && s.meta.extra ? JSON.stringify(s.meta.extra) : undefined,
  agent: s.meta && s.meta.agent,
  agentMode: s.meta && s.meta.agentMode,
  bypass: s.meta && s.meta.bypass === '1' ? '1' : undefined,
  hidden: s.meta && s.meta.hidden ? '1' : undefined,
  warm: s.meta && s.meta.warm === '1' ? '1' : undefined,
  logPath: (s.meta && s.meta.logPath) || undefined,
  ctxWin: s.meta && ctxWinOk(s.meta.ctxWin) ? String(s.meta.ctxWin) : undefined,
  ctxRun: undefined,
  card: undefined,
});
/**
 * The Claude tab name for other sessions (t1211, claude --name): the project folder and the tab title, for example "MARKETING-Claude-2" (in Russian capitals).
 * Only letters, digits and _ . -, since the name also passes through cmd.exe (SAFE in cmd-shim.js).
 * @param dir the project folder @param title the tab title
 */
export function tabName(dir: string, title: string) {
  const base = nameClean(path.basename(dir));
  return [base, bareOfProject(base, nameClean(title))].filter(Boolean).join('-').slice(0, 64);
}
/** A name for --name without spaces and without characters absent from SAFE in cmd-shim.js (tabName). */
const nameClean = (s: string) => s.replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_.-]/gu, '');
/**
 * A title without the project prefix (t2005): "Pinter-Pinter-Claude" becomes "Claude". Names corrupted before t2005 have the prefix repeated
 * many times and cut to 64 characters: from the tail "Pinter-Pin" a stub of the prefix is left, and it is removed too. The letter case does not matter:
 * a project folder on Windows can arrive in another spelling.
 * @param base the project folder after nameClean @param t the title after nameClean
 */
function bareOfProject(base: string, t: string) {
  if (!base) return t;
  const pre = `${base}-`.toLowerCase();
  let cut = false;
  while (t.toLowerCase().startsWith(pre)) {
    t = t.slice(pre.length);
    cut = true;
  }
  return cut && pre.startsWith(t.toLowerCase()) ? '' : t;
}
/**
 * Is the Claude theme actually the name for other sessions (t2005)? With --name Claude keeps "✳ <name>" in the title all the time, after an answer too
 * (spikes\t2005-tabname\real-title.txt), and the daemon takes it as the theme. Then revive added the project again: "Pinter-Pinter-…-Claude".
 * The name has no spaces (nameClean) and carries the project folder prefix.
 * @param dir the project folder @param t autoTitle
 */
export function isTabNameEcho(dir: string, t?: string) {
  const base = nameClean(path.basename(dir || ''));
  return !!(base && t && /^[\p{L}\p{N}_.-]+$/u.test(t) && t.toLowerCase().startsWith(`${base}-`.toLowerCase()));
}
/**
 * The tab title for the window and messages: shownTitle, but the name for other sessions does not count as a theme (t2005), so the tab title is visible.
 * @param s a terminal or a tab from the file @param dir the project folder; s.project by default
 */
export const titleOf = (s: any, dir: string = s && s.project) =>
  shownTitle(s && isTabNameEcho(dir, s.autoTitle) ? { ...s, autoTitle: '' } : s);
/**
 * The name of a new tab: "Claude", "Claude 2"…, the smallest one that neither the live terminals nor the tabs from the file have.
 * The file is needed for finished tabs: otherwise a new one would get a finished tab's name. A closed tab is removed from the file, so its name is free.
 * @param saved the names from the tabs file
 */
export function freeTitle(base: string, live: any[], saved: string[]) {
  const taken = new Set([...live.map((s) => s.title), ...saved]);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}
/**
 * A mark in the daemon's meta on a tab opened by kermach agent open (t1760): the next task for the same agent goes into it and not into a new tab.
 * The tabs of card agents, the main one and its companions do not carry it, so tasks do not go there; tabs from the "+" menu carry HAND_MARK and are taken too (t1769). If the daemon restarted, the tabs are new and there is no mark.
 */
export const TASK_MARK = 'agentTask';
/** A mark in the meta of a tab opened by a person from a window (the "+" menu, the empty window's buttons; t1769): a task for the same agent goes into it too. */
export const HAND_MARK = 'byHand';
