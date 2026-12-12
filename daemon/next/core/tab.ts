// A tab as data (plan 03 S7.6): everything the rules of a tab read and change, in one immutable record. A rule
// returns a patch; the owner of the tab makes a new record from it. What cannot be data — the process, the copy of
// the screen, the subscribers, the timers — is not here.
import type { TabDesc } from './tab-info.ts';
import { STARTING, type Life } from './life.ts';

/** The wake-up recipe from the window (t1751): the program and its arguments with --resume. No --resume — no recipe. */
export interface WakeRecipe {
  readonly file: string;
  readonly args: string[];
  readonly env: Record<string, string> | undefined;
  readonly note: string;
}

export interface Tab {
  readonly sid: string;
  /** The description of the tab: it outlives a restart of the window and is written to sessions.json. */
  readonly desc: TabDesc;
  readonly cols: number;
  readonly rows: number;
  /** By the time window spawnFrom..spawnTo, terminate checks that the number is its own (t141). */
  readonly spawnFrom: number;
  readonly spawnTo: number;
  // Sleep (t1751). wake is the wake-up recipe from the window, in memory only (env is not written to sessions.json).
  // The stage of sleep (going down, asleep) and the input held until claude has come up are in `life` below.
  readonly wake: WakeRecipe | null;
  /** The stage of the life of the tab: start, work, sleep, wake-up, closing, end — and the held input (core/life.ts). */
  readonly life: Life;
  // The last real input (ms). draft — text was typed without Enter: claude --resume will not bring it back.
  readonly inputAt: number;
  readonly draft: boolean;
  readonly wokeAt: number;
  // The last output and the last status line (ms) — they show that a claude that woke up is ready for input.
  readonly outAt: number;
  readonly statusAt: number;
  /** Why the tab was not put to sleep last time — written to the journal once per reason. */
  readonly sleepSkip: string;
  // Warm-up (t1826): warmAt — when the last one was sent (ms); warmTurn — a warm-up turn is running; warmSkip — the reason for a skip, for the journal.
  // hand — claude was started by hand (t2029): the end of the turn is seen by the title; busy — the spinner of this turn has already been seen.
  readonly warmAt: number;
  readonly warmTurn: { at: number; hand?: boolean; busy?: boolean } | null;
  readonly warmSkip: string;
  /** What the window shows at the ♨ icon (t2046). Not in desc — it is not written to sessions.json. */
  readonly warmLast: { how: 'sent' | 'skip'; why: string; at: number } | null;
  readonly warmMiss: number;
  /** The conversation log, from the hooks — the version of Claude is learned from it. */
  readonly transcript: string;
  // Not in desc — not written to sessions.json: after a daemon restart they would no longer be true.
  /** The last hook event. */
  readonly hook: Record<string, any> | null;
  /** The last command to the agent and the start of its reply (t1469), secrets hidden. */
  readonly prompt: { text: string; at: string } | null;
  readonly reply: { text: string; at: string; ask?: string } | null;
  /** The values hidden in the commands of the tab (t1853). */
  readonly cmdSecrets: ReadonlySet<string>;
  /** "Not yet looked at" (t1470). */
  readonly unseen: boolean;
  /** The state of the agent (t13): 'working' | 'waiting' | 'done' | 'error' | ''. */
  readonly state: string;
  /** What set the state (by): a repeat of the same state from the hook and from the Codex OSC 9 is broadcast once (t1210). */
  readonly stateBy: string;
  readonly stateAt: string;
  /** An agent started by hand in a plain terminal (t1858): the window recognizes it and reports it with the runs command. */
  readonly runs: string;
  /** What the window sent, as it is. */
  readonly runsKind: string;
  /** The Codex menu before a conversation ("Hooks need review", t1210) is on the screen. */
  readonly menu: boolean;
  /** Until this time a spinner in the title does not mean "working" (SETTLE_MS). */
  readonly settleUntil: number;
  /** When "working" began (ms) — for the "done" sound of agents without hooks (LOUD_WORK_MS). */
  readonly workingAt: number;
  // The Codex turn line (CODEX_BUSY, t609): since when it has been visible and since when it has been absent (ms, 0 — not so), and whether it was seen in this "working".
  readonly busyOn: number;
  readonly busyOff: number;
  readonly busySeen: boolean;
  /** The screen row where the turn line was last seen (-1 — not seen since a reset or a size change). */
  readonly busyRow: number;
  /** When the last output was (ms). */
  readonly dataAt: number;
  /** The look at the turn line that is planned: its number; null — none, or it was reset. */
  readonly busyTimer: number | null;
  /** The number of the last planned look. */
  readonly busyStarted: number;
  readonly busyDue: number;
  /** When the conversation number of Claude last changed (ms). */
  readonly claudeIdAt: number;
  /** Whether the Codex conversation number was already searched for in the logs (codexRollout, t777): once per tab. */
  readonly codexLooked: boolean;
  /** When Enter was last typed in the tab (ms): the turn starts from it, and the log of its own Codex is written after it (t1057). */
  readonly enterAt: number;
  // An unrequested scroll of the alternate screen (t1464).
  readonly joltCalm: number;
  /** What the timers of the tab need when they are due: the process the timer was started for, the start of a wake-up. */
  readonly warmEnterGen: number;
  readonly sleepGen: number;
  readonly wakeGen: number;
  readonly wakeT0: number;
  readonly wakeInputGen: number;
  /** The generation of the terminal process: 1 for the first one, the next number at every wake-up. */
  readonly gen: number;
  // The DA1 question at start is answered by da1Step.
  readonly da1Tail: string;
  readonly da1Until: number;
}

/** What a new tab is given; the rest starts empty. */
export type NewTab = Pick<Tab, 'sid' | 'desc' | 'cols' | 'rows' | 'wake' | 'inputAt'>;

const NO_SECRETS: ReadonlySet<string> = new Set<string>();

/** A tab that has just been asked for: no process yet, nothing known about the agent. */
export const newTab = (o: NewTab): Tab => ({
  sid: o.sid,
  desc: o.desc,
  cols: o.cols,
  rows: o.rows,
  spawnFrom: 0,
  spawnTo: 0,
  wake: o.wake,
  life: STARTING,
  inputAt: o.inputAt,
  draft: false,
  wokeAt: 0,
  outAt: 0,
  statusAt: 0,
  sleepSkip: '',
  warmAt: 0,
  warmTurn: null,
  warmSkip: '',
  warmLast: null,
  warmMiss: 0,
  transcript: '',
  hook: null,
  prompt: null,
  reply: null,
  cmdSecrets: NO_SECRETS,
  unseen: false,
  state: '',
  stateBy: '',
  stateAt: '',
  runs: '',
  runsKind: '',
  menu: false,
  settleUntil: 0,
  workingAt: 0,
  busyOn: 0,
  busyOff: 0,
  busySeen: false,
  busyRow: -1,
  dataAt: 0,
  busyTimer: null,
  busyStarted: 0,
  busyDue: 0,
  claudeIdAt: 0,
  codexLooked: false,
  enterAt: 0,
  joltCalm: 0,
  warmEnterGen: 0,
  sleepGen: 0,
  wakeGen: 0,
  wakeT0: 0,
  wakeInputGen: 0,
  gen: 0,
  da1Tail: '',
  da1Until: 0,
});

/** The wake-up recipe from the window (t1751): the program and its arguments with --resume. No --resume — no recipe. */
export function wakeRecipe(w: any): WakeRecipe | null {
  if (
    !w ||
    typeof w !== 'object' ||
    typeof w.file !== 'string' ||
    !w.file ||
    !Array.isArray(w.args) ||
    !w.args.includes('--resume')
  )
    return null;
  const env = w.env && typeof w.env === 'object' ? (w.env as Record<string, string>) : undefined;
  return {
    file: w.file,
    args: w.args.map(String),
    env,
    note: String(w.note || 'спит — нажмите клавишу').slice(0, 200),
  };
}
