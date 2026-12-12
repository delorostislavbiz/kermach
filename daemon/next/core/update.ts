// The tab as a pure function (plan 03 S7.9, design note §4): `update(tab, msg, env)` gives the new record of the tab
// and the commands to run. It decides everything a tab decides and does nothing: no clock (the time comes in `env`),
// no process, no screen, no file. What it has to look at — the rows of the screen, the journals of Codex — it asks
// through `env.look`, in the same turn, as the rules of the groups already did.
//
// One message is one step. A command `Feed`, `WakeUp` or `LookBusy` is a continuation: the one who runs the list
// gives it back to `update` at once, before the next command of the list, so the order of the changes and of what
// is done stays the one the list says. `SpawnWake` is the command with an outcome: after it comes `Spawning`, then
// `Spawned` and `WakeSpawned`, or `WakeFailed` — in the same turn too.
// PORTED from the Session class of daemon/daemon.js (Russian comments and ticket numbers kept).
import { tabAgent, tabInfo, type TabDesc, type TabView } from './tab-info.ts';
import { busyLook, busyResetStep, lookBusyStep, type BusyScreen } from './codex-busy.ts';
import { BUSY_LOOK_MS, DA1_MS, DA1_REPLY } from './state-rules.ts';
import { kindChanged, runsChanged, setState as nextState, titleSignal, type AgentModel } from './agent-state.ts';
import { logLine, lookBusy, output, writePty, type Command } from './commands.ts';
import type { HookBody } from './hook-body.ts';
import { hookStep } from './hook-step.ts';
import { mayWarm } from './warm.ts';
import { feedStep } from './input.ts';
import { osc9Step, type Osc9Look } from './codex-rollout.ts';
import { altScrollStep, joltBackStep, joltStep, resizeStep, type SizeTab } from './redraw.ts';
import { da1Step, topicStep } from './title.ts';
import { hold, wakeFailed, wakeLook, wakeSpawned, wakeStart, wakeStep, woke, type WakeTab } from './wake.ts';
import { fellAsleep, maySleep, sleepBlockOf, sleepStuck, type SleepTab } from './sleep.ts';
import type { Tab } from './tab.ts';
import { defectLine, holds, next, type LifeEvent } from './life.ts';
import type { TabSignal } from './tab-signal.ts';

/** What `update` looks at in the same turn: the screen of the tab and the files next to it. Read-only. */
export interface TabLook extends Osc9Look {
  /** The rows of the copy of the screen as text, the scrollback first; `last` — only that many from the bottom. */
  readonly lines: (last?: number) => string[];
  /** The visible screen for pure parsing (core/codex-busy.ts): row 0 is the top one. */
  readonly visible: () => BusyScreen;
  /** The version of Claude from the tail of the transcript; '' — not there. */
  readonly transcriptVersion: (file: string) => string;
}

/** The facts of the turn that are not in the record of the tab. They are read anew for every message. */
export interface TabEnv {
  /** The time of the daemon (plan 03 S5): one value for the whole turn. */
  readonly now: number;
  /** The system clock: for what is compared with times the system gives (the window of the process start, dates of files). */
  readonly wall: number;
  /** The number of the root process: 0 while there is none. */
  readonly pid: number;
  /** The process in the pty has exited: the exit code is known before the exit event (infra/Pty.ts). */
  readonly ptyExited: boolean;
  /** How many clients are subscribed. */
  readonly attached: number;
  /** The terminal is still in the list of the daemon. */
  readonly alive: boolean;
  /** The sleep threshold of Claude tabs in minutes (t1751): 0 — do not put to sleep. */
  readonly sleepMin: number;
  /** Cache warm-up (t1826): the pause between warm-ups and the limit counted from the last real turn, ms. */
  readonly warmMs: number;
  readonly warmMaxMs: number;
  readonly look: TabLook;
}

/** Everything that can happen to a tab: the signals of its process and screen, and what the daemon asks. */
export type TabMsg =
  | Exclude<TabSignal, { readonly _tag: 'TimerFired' }>
  /** A named timer of the tab is due and its start still counts. */
  | { readonly _tag: 'TimerDue'; readonly name: string }
  /** Input from the window or from a plugin (write). */
  | { readonly _tag: 'Input'; readonly data: string }
  | { readonly _tag: 'Resize'; readonly cols: number; readonly rows: number }
  | { readonly _tag: 'SetState'; readonly state: string; readonly by: string }
  /** The window recognized an agent in a plain terminal, or its exit (t1858). */
  | { readonly _tag: 'SetRuns'; readonly kind: unknown }
  /** A hook event of this tab; `reply` — the tail of the transcript, if it had to be read. */
  | { readonly _tag: 'Hook'; readonly source: string; readonly e: HookBody; readonly reply: string | undefined }
  /** The looks of the daemon: is it time to put the tab to sleep, to warm its cache. */
  | { readonly _tag: 'MaySleep' }
  | { readonly _tag: 'MayWarm' }
  /** The kind of the tab was changed by the update command (t628); `was` — the kind before. */
  | { readonly _tag: 'KindChanged'; readonly was: string }
  /** Fields of the description. */
  | { readonly _tag: 'Desc'; readonly fields: TabDesc }
  /** The window showed the tab. */
  | { readonly _tag: 'Seen' }
  /** The number of the root process is known: the tab is in `list` from now on. */
  | { readonly _tag: 'PidKnown' }
  /** The tab is being closed. */
  | { readonly _tag: 'Kill' }
  /** The terminal is over. */
  | { readonly _tag: 'End'; readonly code: number; readonly state: 'exited' | 'error' }
  /** A terminal process is about to be started for the tab, and: it is started. */
  | { readonly _tag: 'Spawning' }
  | { readonly _tag: 'Spawned' }
  /** The outcome of `SpawnWake`. */
  | { readonly _tag: 'WakeSpawned' }
  | { readonly _tag: 'WakeFailed'; readonly error: string }
  /** The continuations: commands that come back as messages at once. */
  | { readonly _tag: 'Feed'; readonly data: string }
  | { readonly _tag: 'WakeUp' }
  | { readonly _tag: 'LookBusy'; readonly ms: number };

export interface Step {
  readonly tab: Tab;
  readonly commands: readonly Command[];
}

const NOTHING: readonly Command[] = [];
const same = (tab: Tab): Step => ({ tab, commands: NOTHING });
/** A step of a group of rules: its patch makes the new record, its actions are the commands. */
const apply = (tab: Tab, s: { readonly patch: Partial<Tab>; readonly actions: readonly Command[] }): Step => ({
  tab: { ...tab, ...s.patch },
  commands: s.actions,
});
/** Fields of the description: a new description, the keys keep their order (a new key goes last). */
const withDesc = (tab: Tab, fields: TabDesc): Tab => ({ ...tab, desc: { ...tab.desc, ...fields } });

/** The kind of an agent tab: claude, codex, credits, the name from agent:<name>; '' — an ordinary terminal. */
export const agentOf = (tab: Tab): string => tabAgent(tab.desc);

/** The tab as the windows see it (the input of `tabInfo`). */
export const viewOf = (tab: Tab, env: Pick<TabEnv, 'pid' | 'attached'>): TabView => ({
  desc: tab.desc,
  life: tab.life,
  pid: env.pid,
  cols: tab.cols,
  rows: tab.rows,
  attached: env.attached,
  hook: tab.hook,
  state: tab.state,
  stateAt: tab.stateAt,
  prompt: tab.prompt,
  reply: tab.reply,
  unseen: tab.unseen,
  runs: tab.runs,
  runsKind: tab.runsKind,
  warmLast: tab.warmLast,
});

/** What `list` and the events say about the tab. */
export const infoOf = (tab: Tab, env: Pick<TabEnv, 'pid' | 'attached'>): Record<string, any> =>
  tabInfo(viewOf(tab, env));

/** The part of a tab that the state rules read. Whose state the tab shows: the agent of the tab, or an agent started by hand. */
const model = (tab: Tab): AgentModel => ({
  sid: tab.sid,
  agent: agentOf(tab),
  stateAgent: agentOf(tab) || tab.runs,
  state: tab.state,
  stateBy: tab.stateBy,
  stateAt: tab.stateAt,
  unseen: tab.unseen,
  workingAt: tab.workingAt,
  busySeen: tab.busySeen,
  busyOn: tab.busyOn,
  busyOff: tab.busyOff,
  settleUntil: tab.settleUntil,
  warmTurn: tab.warmTurn,
});

/** The tab as the rules of waking read it (core/wake.ts). */
const wakeTab = (tab: Tab, env: TabEnv): WakeTab => ({
  ...viewOf(tab, env),
  sid: tab.sid,
  wakeArgs: tab.wake ? tab.wake.args : null,
  gen: tab.gen,
  wakeGen: tab.wakeGen,
  wakeInputGen: tab.wakeInputGen,
  wakeT0: tab.wakeT0,
  statusAt: tab.statusAt,
  outAt: tab.outAt,
  ptyExited: env.ptyExited,
});

/** The last real turn, input or wake-up (ms). A warm-up turn does not move stateAt. */
const humanAt = (tab: Tab): number => Math.max(Date.parse(tab.stateAt) || 0, tab.inputAt, tab.wokeAt);

/** Whether the warm-up limit has run out. */
const warmOver = (tab: Tab, env: TabEnv): boolean => env.warmMaxMs > 0 && env.now - humanAt(tab) >= env.warmMaxMs;

/** The tab as the rules of sleep read it (core/sleep.ts). */
const sleepTab = (tab: Tab, env: TabEnv): SleepTab => ({
  ...viewOf(tab, env),
  sid: tab.sid,
  agent: agentOf(tab),
  canWake: !!tab.wake,
  wakeNote: tab.wake ? tab.wake.note : '',
  ptyExited: env.ptyExited,
  humanAt: humanAt(tab),
  warmOver: warmOver(tab, env),
  warmMaxMs: env.warmMaxMs,
  warmSkip: tab.warmSkip,
  draft: tab.draft,
  sleepSkip: tab.sleepSkip,
  gen: tab.gen,
  sleepGen: tab.sleepGen,
});

/** The tab as the rules of the size read it (core/redraw.ts). */
const sizeTab = (tab: Tab, env: TabEnv): SizeTab => ({
  sid: tab.sid,
  cols: tab.cols,
  rows: tab.rows,
  ptyExited: env.ptyExited,
});

/** How many rows from the bottom of the buffer the sleep look reads, as legacy `sleepBlock` did. */
const SLEEP_LOOK_ROWS = 40;

/** What on the screen prevents sleep: the background-tasks bar in the bottom rows, or the limit line. '' — nothing. */
const sleepBlock = (env: TabEnv): string => {
  // The screen is asked for the bottom rows only (docs/answers-03-s6.md §5): a long scrollback is not turned into
  // text at every look. The slice stays: a look may give more.
  const rows = env.look.lines(SLEEP_LOOK_ROWS);
  const lines: string[] = [];
  for (const row of rows.slice(Math.max(0, rows.length - SLEEP_LOOK_ROWS))) {
    const t = row.trim();
    if (t) lines.push(t);
  }
  return sleepBlockOf(lines);
};

/** The version of Claude (t2046): the version field in the tail of the conversation log, otherwise the "Claude Code v…" header on the screen; '' — not found. */
const claudeVersion = (tab: Tab, env: TabEnv): string => {
  const v = env.look.transcriptVersion(tab.transcript);
  if (v) return v;
  const rows = env.look.lines();
  for (let i = rows.length - 1; i >= 0; i--) {
    const m = /Claude Code v?(\d+\.\d+\.\d+\S*)/.exec(rows[i] ?? '');
    if (m) return m[1] ?? '';
  }
  return '';
};

/** The tab goes to its next stage (core/life.ts). An edge that is not in the table is a defect: one line in the journal. */
const move = (tab: Tab, ev: LifeEvent): Step => {
  const m = next(tab.life, ev);
  return {
    tab: { ...tab, life: m.life },
    commands: m.illegal ? [logLine(defectLine(tab.sid, tab.life, ev))] : NOTHING,
  };
};

/**
 * The output of the process: to the screen copy and to the subscribers.
 * At start the console asks the terminal "who are you" (DA1) and for up to 3 s does not let the output of the program through until it gets an answer.
 * There may be no window at that moment — the daemon answers. The question is cut out of the output: otherwise the window would answer a second time.
 * Only the first question — the console asks it; the next ones are asked by programs, and the window answers them.
 */
const onData = (tab: Tab, data: string, env: TabEnv): Step => {
  let t = tab;
  let d = data;
  const commands: Command[] = [];
  if (t.da1Until) {
    const s = da1Step(t.da1Tail, d, env.now, t.da1Until);
    t = { ...t, da1Tail: s.tail, da1Until: s.until };
    // the process may have exited already
    if (s.reply) commands.push({ _tag: 'WriteQuiet', data: DA1_REPLY });
    d = s.out;
  }
  if (!d) return { tab: t, commands };
  const codex = agentOf(t) === 'codex';
  t = codex ? { ...t, outAt: env.now, dataAt: env.now } : { ...t, outAt: env.now };
  if (codex) commands.push(lookBusy(BUSY_LOOK_MS));
  commands.push(output(d));
  return { tab: t, commands };
};

/**
 * A title from the program (OSC 0 or 2). Claude writes "<icon> <topic>": ✳ waits, ◐◑ works.
 * Only a title with an icon is taken, and one without: this filters out the program name and the path that ConPTY and cmd.exe set,
 * and the empty title at exit. The icon changes once a second — updated is sent only when the topic became different.
 */
const onTitle = (tab: Tab, title: string, env: TabEnv): Step => {
  // The state by the title: the rules are in core/agent-state.ts (titleSignal).
  const sig = titleSignal(model(tab), String(title).trim(), env.now);
  const state = sig ? apply(tab, nextState(model(tab), sig, 'title', env.now)) : same(tab);
  const topic = topicStep({ ...viewOf(state.tab, env), agent: agentOf(state.tab) }, title);
  return {
    tab: topic.autoTitle !== undefined ? withDesc(state.tab, { autoTitle: topic.autoTitle }) : state.tab,
    commands: [...state.commands, ...topic.actions],
  };
};

/** The Codex OSC 9 — the end of a turn or a question; the conversation number from the logs if SessionStart did not come. The rules are in core/codex-rollout.ts. */
const onOsc9 = (tab: Tab, d: string, env: TabEnv): Step => {
  const step = osc9Step(
    { ...model(tab), ...viewOf(tab, env), codexLooked: tab.codexLooked, enterAt: tab.enterAt },
    d,
    env.now,
    env.look,
  );
  const t = { ...tab, ...step.patch };
  return { tab: step.meta ? withDesc(t, { meta: step.meta }) : t, commands: step.actions };
};

/**
 * The state of Codex by the turn line (CODEX_BUSY). "Done" → "working": the line has been visible for BUSY_ON_MS.
 * "Working" → "done": the line has been absent for BUSY_OFF_MS and there has been no output for BUSY_QUIET_MS, and the line was seen in this "working" —
 * the turn was interrupted (Esc, Ctrl+C), there is no OSC 9 then. "■ Conversation interrupted" in place of the line — at once (t648).
 * "No state" → "working" — the same as from "done" (t628, t637). The line does not change "waiting": during a question it is absent.
 */
const busyState = (tab: Tab, env: TabEnv): Step =>
  apply(
    tab,
    busyLook({ ...model(tab), menu: tab.menu, busyRow: tab.busyRow, dataAt: tab.dataAt }, env.look.visible(), env.now),
  );

/** A timer of the tab is due and its start still counts. What the handlers need is in the fields of the tab. */
const onTimer = (tab: Tab, name: string, env: TabEnv): Step => {
  switch (name) {
    case 'warm-enter':
      // The mark `runs` is not looked at here, on purpose: the reason is next to the start of this timer in warm.ts.
      return tab.gen === tab.warmEnterGen && !env.ptyExited ? { tab, commands: [writePty('\r')] } : same(tab);
    case 'sleep-stuck':
      // The exit of the tree being put to sleep did not come within SLEEP_EXIT_MS: the rule is in core/sleep.ts.
      return apply(tab, sleepStuck(sleepTab(tab, env)));
    case 'wake-look':
      // A look at the claude that is waking up (every 250 ms): is it ready for the held input.
      return apply(tab, wakeLook(wakeTab(tab, env), env.now));
    case 'wake-input':
      // One piece of the held input goes to the process; the next one WAKE_ENTER_MS later (the timer `wake-input`).
      return apply(tab, wakeStep(wakeTab(tab, env)));
    case 'busy-timer':
      // The screen is read after an empty write: by then all the output before it has been parsed.
      return { tab, commands: [{ _tag: 'AfterScreen', sig: { _tag: 'BusyLooked', seq: tab.busyStarted } }] };
    case 'jolt':
      // The width of the pty goes one column down and back: the program draws the frame again. The rule is in core/redraw.ts.
      return apply(tab, joltStep(sizeTab(tab, env), env.now));
    case 'jolt-back':
      return apply(tab, joltBackStep(sizeTab(tab, env), env.now));
    default:
      return same(tab);
  }
};

/** A hook event of this tab (domain/hooks.ts chose the tab): the rules are core/hook-step.ts. */
const onHook = (tab: Tab, source: string, e: HookBody, reply: string | undefined, env: TabEnv): Step => {
  const step = hookStep(
    {
      ...viewOf(tab, env),
      ...model(tab),
      hook: tab.hook,
      statusAt: tab.statusAt,
      claudeIdAt: tab.claudeIdAt,
      transcript: tab.transcript,
      cmdSecrets: tab.cmdSecrets,
    },
    source,
    e,
    // Two clocks on purpose: the time of the turn, and the system clock for `claudeIdAt`.
    { now: env.now, wall: env.wall },
    reply,
  );
  return { tab: { ...(step.meta ? withDesc(tab, { meta: step.meta }) : tab), ...step.patch }, commands: step.actions };
};

/**
 * Whether it is time to warm up (t1826, a daemon timer). Only a Claude in "done", not asleep, with no typed text, no menu, no background tasks and no limit line.
 * A Claude tab needs a conversation number. Both a Claude tab and a claude started by hand (t2029) are warmed only when there is an
 * empty input box at the bottom of the screen (inputBox): "allow?" questions are invisible without hooks, the title shows them as "done" too, and the Enter of the warm-up would pick an item.
 * In a Claude tab (t2039) the up arrow and Ctrl+R do not set draft, and /model and /rewind open a choice without hooks: without the box the text
 * of the warm-up would go out together with a past command, into a search, or as an Enter into a choice.
 * The pause is warmMs from the latest of the real turn, the input and the previous warm-up.
 */
const onMayWarm = (tab: Tab, env: TabEnv): Step =>
  apply(
    tab,
    mayWarm(
      {
        ...viewOf(tab, env),
        warmLast: tab.warmLast,
        sid: tab.sid,
        agent: agentOf(tab),
        ptyExited: env.ptyExited,
        menu: tab.menu,
        draft: tab.draft,
        humanAt: humanAt(tab),
        warmAt: tab.warmAt,
        warmMs: env.warmMs,
        warmMaxMs: env.warmMaxMs,
        warmOver: warmOver(tab, env),
        warmSkip: tab.warmSkip,
        warmMiss: tab.warmMiss,
        warmTurn: tab.warmTurn,
        gen: tab.gen,
      },
      env.now,
      {
        block: () => sleepBlock(env),
        rows: () => env.look.lines(),
        version: () => claudeVersion(tab, env),
      },
    ),
  );

/**
 * One step of a tab: the new record and the commands, in the order they are to be run. Pure: the same tab, message
 * and facts give the same step, and the record that came in is not changed.
 */
export function update(tab: Tab, msg: TabMsg, env: TabEnv): Step {
  switch (msg._tag) {
    // Whether the process is still the tab's own is checked here, when the signal is applied, not when it arrived: the tab may have been woken in between.
    case 'PtyPid':
      return {
        tab: msg.gen === tab.gen ? { ...tab, spawnTo: msg.at } : tab,
        // The wait for the number ends for the process it was started for, the current one or not.
        commands: [{ _tag: 'PidApplied', gen: msg.gen }],
      };
    case 'PtyOutput':
      return msg.gen === tab.gen ? onData(tab, msg.data, env) : same(tab);
    case 'PtyExited':
      if (msg.gen !== tab.gen) return same(tab);
      // The claude that was being put to sleep has exited (t1751): the tab, the screen copy and the subscriptions stay. The rule is in core/sleep.ts.
      if (tab.life._tag === 'falling') return apply(tab, fellAsleep(sleepTab(tab, env), msg.code));
      return { tab, commands: [{ _tag: 'Exit', code: msg.code }] };
    case 'Woke':
      return msg.gen === tab.gen ? apply(tab, woke(wakeTab(tab, env))) : same(tab);
    case 'TitleChanged':
      return onTitle(tab, msg.title, env);
    case 'Osc9':
      return onOsc9(tab, msg.data, env);
    case 'AltScrolled':
      // The alternate screen of an agent tab scrolled as a whole — redraw it (t1464).
      return { tab, commands: altScrollStep(env.now, tab.joltCalm) };
    case 'TimerDue':
      return onTimer(tab, msg.name, env);
    case 'BusyLooked': {
      // busyReset between the timer and the look erases the number — then the look is stale (t637).
      if (tab.busyTimer !== msg.seq) return same(tab);
      const t: Tab = { ...tab, busyTimer: null };
      try {
        return env.alive && agentOf(t) === 'codex' ? busyState(t, env) : same(t);
      } catch (e) {
        return {
          tab: t,
          commands: [logLine(`терминал ${t.sid}: строка хода не разобрана: ${(e as Error)?.stack || e}`)],
        };
      }
    }
    // For a tab that is asleep or while claude is coming up, hold the input (wake the one that is asleep; focus and the mouse do not wake it); otherwise it goes to the process.
    case 'Input':
      return holds(tab.life)
        ? apply(tab, hold(wakeTab(tab, env), msg.data, env.now))
        : update(tab, { _tag: 'Feed', data: msg.data }, env);
    // The input goes to the process, with the marks of the state and of the time.
    case 'Feed':
      return apply(tab, feedStep({ ...model(tab), menu: tab.menu }, msg.data, env.now));
    // Wake up: claude --resume in the same terminal with the current conversation number (after /clear it is another one). The input follows when claude is ready.
    case 'WakeUp':
      return apply(tab, wakeStart(wakeTab(tab, env), env.now));
    // Look at the Codex turn line after ms (t609). One check per window of ms: the output comes in chunks dozens of times a second.
    case 'LookBusy':
      return apply(
        tab,
        lookBusyStep({ busyTimer: tab.busyTimer, busyDue: tab.busyDue, busyStarted: tab.busyStarted }, msg.ms, env.now),
      );
    case 'Resize':
      return apply(tab, resizeStep(sizeTab(tab, env), msg.cols, msg.rows));
    // Change the state of the agent: the rules are in core/agent-state.ts.
    case 'SetState':
      return apply(tab, nextState(model(tab), msg.state, msg.by, env.now));
    // Accepted are the agents whose title shows both "working" and the end of a turn: claude and the TITLE_RULES catalogue. Codex is not:
    // its end of a turn is OSC 9 and the turn line. A change resets to "no state", as a change of kind does.
    case 'SetRuns':
      return apply(
        tab,
        runsChanged({ sid: tab.sid, agent: agentOf(tab), state: tab.state, runs: tab.runs }, msg.kind, env.now),
      );
    case 'Hook':
      return onHook(tab, msg.source, msg.e, msg.reply, env);
    // Whether it is time to put the tab to sleep (t1751, a daemon timer). Only a Claude tab that can be woken (has a wake recipe) and has a conversation number, with "done" for longer than the threshold,
    // counted from the latest of "done", the last input and the last wake-up; with no typed text, no background tasks and no limit line on the screen.
    case 'MaySleep':
      return apply(
        tab,
        maySleep(sleepTab(tab, env), env.sleepMin, env.now, () => sleepBlock(env)),
      );
    case 'MayWarm':
      return onMayWarm(tab, env);
    // The state of the previous agent says nothing about the new one, and a shell has no state at all. Reset to "no state". The state event is sent
    // so that the window and plugins reread the list. If the kind was changed away from codex, forget the turn line (t626).
    case 'KindChanged': {
      const reset = msg.was === 'codex' ? apply(tab, busyResetStep()) : same(tab);
      const t = reset.tab;
      const changed = apply(t, kindChanged({ sid: t.sid, agent: agentOf(t), state: t.state }, msg.was, env.now));
      return { tab: changed.tab, commands: [...reset.commands, ...changed.commands] };
    }
    case 'Desc':
      return same(withDesc(tab, msg.fields));
    case 'Seen':
      return same({ ...tab, unseen: false });
    case 'PidKnown':
      return move(tab, { _tag: 'PidKnown' });
    case 'Kill':
      return move(tab, { _tag: 'Kill' });
    // The terminal is over: close the screen copy. The log of the tab (t1059): meta.logPath from a plugin — the screen buffer as plain
    // text into a file. The timers end with the lifetime of the tab (TabRuntime): nothing to stop here.
    case 'End': {
      // D-007: a second end of a tab that is over does nothing — its screen is closed already.
      if (tab.life._tag === 'exited') return move(tab, { _tag: 'End', code: msg.code, state: msg.state });
      const m = move({ ...tab, busyTimer: null }, { _tag: 'End', code: msg.code, state: msg.state });
      return {
        tab: m.tab,
        commands: [...m.commands, { _tag: 'CloseScreen', logPath: (m.tab.desc.meta || {}).logPath }],
      };
    }
    // By the time window spawnFrom..spawnTo, the kill checks that the number is its own (t141). The end of the window is the time the number became visible (PtyPid).
    case 'Spawning':
      return same({ ...tab, da1Tail: '', da1Until: env.now + DA1_MS, spawnFrom: env.wall, gen: tab.gen + 1 });
    case 'Spawned':
      return same({ ...tab, spawnTo: env.wall });
    case 'WakeSpawned':
      return apply(tab, wakeSpawned(tab.gen, env.now));
    case 'WakeFailed':
      return apply(tab, wakeFailed(wakeTab(tab, env), msg.error));
  }
}
