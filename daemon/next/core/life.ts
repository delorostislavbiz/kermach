// The life of a tab (plan 03 S7.7, docs/answers-03-s7-7.md): one value instead of the flags `ready`, `sleep`, `killed`
// and the loose queue of held input. Every stage carries only what makes sense in it, so a combination that cannot
// be is not written. One pure function moves a tab from stage to stage; an edge that is not in its table is a defect.
//
//   starting  the process is started, its number is not known yet; the tab is not in `list`
//   running   the process runs
//   falling   the tree of claude is being killed for the sleep (t1751); input is held, the exit means "asleep"
//   asleep    no process; input is held and wakes the tab up (it stays held when the tab has no recipe of waking)
//   waking    claude is started again; input is held until it is ready
//   closing   the tab was closed by the command `kill`, the exit has not come; `from` is the stage the tab would be
//             in without the kill
//   exited    the tab is over
//
// `closing.from` is a live stage and goes on by the same table, as the tab did before S7.7: input typed after the
// kill is still held, a sleep that does not end is still cancelled, held input is still given to a waking claude.
// The rules read the stage through `acting`, so a closing tab behaves as in `from` — except that it is not put to
// sleep, not warmed, its exit is the end and never "asleep", and the state of its exit is never `error`. The number
// of the process does not come to a closing tab: a tab is closed while starting only by the stop of the daemon or by
// a wait for the number that failed.
import { logLine, type Command } from './commands.ts';

/** Input held for the tab, in the order it came. */
export type Held = readonly string[];

/** A stage in which the tab lives. */
export type Live =
  | { readonly _tag: 'starting' }
  | { readonly _tag: 'running' }
  | { readonly _tag: 'falling'; readonly held: Held | null }
  | { readonly _tag: 'asleep'; readonly held: Held | null }
  | { readonly _tag: 'waking'; readonly held: Held };

export type Closing = { readonly _tag: 'closing'; readonly from: Live };
export type Exited = { readonly _tag: 'exited'; readonly code: number; readonly state: 'exited' | 'error' };
export type Life = Live | Closing | Exited;

export const STARTING: Live = { _tag: 'starting' };
export const RUNNING: Live = { _tag: 'running' };

/** What moves a tab from stage to stage. */
export type LifeEvent =
  /** The number of the root process is known. */
  | { readonly _tag: 'PidKnown' }
  /** The tree of claude is being killed for the sleep. */
  | { readonly _tag: 'Fall' }
  /** The tree did not die in time: the sleep is cancelled. */
  | { readonly _tag: 'SleepCancelled' }
  /** The tree is gone: the tab sleeps. */
  | { readonly _tag: 'Slept' }
  /** A piece of input for a tab that sleeps, falls asleep or wakes. */
  | { readonly _tag: 'Hold'; readonly piece: string }
  /** claude is started again. */
  | { readonly _tag: 'Wake' }
  /** claude did not start: the tab sleeps on, the held input is dropped. */
  | { readonly _tag: 'WakeFailed' }
  /** What is left of the held input after a piece went to the process; null — nothing is held any more. */
  | { readonly _tag: 'Rest'; readonly held: Held | null }
  /** The command `kill`, or the daemon stops. */
  | { readonly _tag: 'Kill' }
  /** The tab is over. */
  | { readonly _tag: 'End'; readonly code: number; readonly state: 'exited' | 'error' };

export interface Moved {
  readonly life: Life;
  /** The edge is not in the table: the stage is kept, the caller writes the defect into the journal. */
  readonly illegal: boolean;
}

const to = (life: Life): Moved => ({ life, illegal: false });
const no = (life: Life): Moved => ({ life, illegal: true });

/** The table of a live stage. Kill and End are the same for every stage and are not here. */
function live(l: Live, ev: Exclude<LifeEvent, { _tag: 'Kill' | 'End' }>): { life: Live; illegal: boolean } {
  const ok = (life: Live) => ({ life, illegal: false });
  const bad = { life: l, illegal: true };
  switch (ev._tag) {
    case 'PidKnown':
      return l._tag === 'starting' ? ok(RUNNING) : bad;
    case 'Fall':
      return l._tag === 'running' ? ok({ _tag: 'falling', held: null }) : bad;
    case 'SleepCancelled':
      return l._tag === 'falling' ? ok(RUNNING) : bad;
    case 'Slept':
      return l._tag === 'falling' ? ok({ _tag: 'asleep', held: l.held }) : bad;
    case 'Hold':
      if (l._tag === 'falling' || l._tag === 'asleep') return ok({ ...l, held: [...(l.held || []), ev.piece] });
      return l._tag === 'waking' ? ok({ _tag: 'waking', held: [...l.held, ev.piece] }) : bad;
    case 'Wake':
      // Nothing is held (the wake-up was not asked by input): the tab runs from the start, as before S7.7.
      return l._tag === 'asleep' ? ok(l.held ? { _tag: 'waking', held: l.held } : RUNNING) : bad;
    case 'WakeFailed':
      return l._tag === 'waking' ? ok({ _tag: 'asleep', held: null }) : bad;
    case 'Rest':
      if (l._tag === 'waking') return ok(ev.held ? { _tag: 'waking', held: ev.held } : RUNNING);
      // `starting` is the first stage of a tab and a wake-up goes asleep → waking → running, never back: no piece
      // timer of a wake-up can be due in it (docs/answers-03-r24.md §2).
      if (ev.held !== null || l._tag === 'starting') return bad;
      // A late piece timer of an earlier wake-up: the input held since then is dropped, as before S7.7.
      return ok(l._tag === 'falling' || l._tag === 'asleep' ? { ...l, held: null } : l);
  }
}

/** Asleep with held input: a stage that lasts for one step (see `next`). */
const heldAsleep = (l: Life): boolean => l._tag === 'asleep' && l.held !== null;

/**
 * A stage that cannot get an end: an asleep tab has no process whose exit would come, the stop of the daemon does
 * not end it (its description stays for the next start), and the command `kill` ends it before it is closing.
 */
const noEnd = (l: Life): boolean => heldAsleep(l) || (l._tag === 'closing' && l.from._tag === 'asleep');

/**
 * What the table of the live stage allows and a closed tab cannot get (docs/answers-03-r23.md §3):
 * - closed while falling asleep: the exit of its process is its end, not its sleep (core/update.ts, `PtyExited`);
 * - closed while asleep — only by the stop of the daemon, and after that no command of a client reaches a tab
 *   (core/line.ts: the "daemon is stopping" refusal): no input, no wake-up; with held input the stage does not exist at all;
 * - closed while waking: the start of claude fails in the step of the wake-up itself, before any kill.
 */
const cannotBeClosed = (from: Live, ev: Exclude<LifeEvent, { _tag: 'Kill' | 'End' }>): boolean => {
  if (from._tag === 'falling') return ev._tag === 'Slept';
  if (from._tag === 'asleep')
    return ev._tag === 'Hold' || ev._tag === 'Wake' || (from.held !== null && ev._tag === 'Rest');
  if (from._tag === 'waking') return ev._tag === 'WakeFailed';
  return false;
};

/** The next stage of a tab. */
export function next(life: Life, ev: LifeEvent): Moved {
  // D-007: a tab that ended at a limit (D-003, D-004, D-006) may still get the exit event of its process. It is
  // expected and changes nothing: the code and the state of the first end stay.
  if (life._tag === 'exited') return ev._tag === 'End' ? to(life) : no(life);
  if (ev._tag === 'End') {
    // The tab is over whatever the table says: its process is gone. From a stage that cannot get an end it is a
    // defect line too — the only edge that is not in the table and still moves the stage.
    return { life: { _tag: 'exited', code: ev.code, state: ev.state }, illegal: noEnd(life) };
  }
  if (life._tag === 'closing') {
    // Closed twice (the command, then the stop of the daemon): still closing. Not an asleep tab: only the stop of
    // the daemon closes it (the command `kill` ends it at once), and the stop closes every tab once.
    if (ev._tag === 'Kill') return life.from._tag === 'asleep' ? no(life) : to(life);
    if (cannotBeClosed(life.from, ev)) return no(life);
    // A closing tab is not put to sleep. A tab is closed while starting only by the stop of the daemon or by a wait
    // for the number that failed: the number does not come to it after that.
    if (ev._tag === 'Fall' || ev._tag === 'PidKnown') return no(life);
    const m = live(life.from, ev);
    return { life: { _tag: 'closing', from: m.life }, illegal: m.illegal };
  }
  // An asleep tab with held input lives inside one step: the rule that held the input wakes the tab at once
  // (core/wake.ts `hold`, core/sleep.ts `fellAsleep`). Nothing but the wake-up comes to it.
  if (heldAsleep(life) && (ev._tag === 'Kill' || ev._tag === 'Hold')) return no(life);
  if (ev._tag === 'Kill') return to({ _tag: 'closing', from: life });
  return live(life, ev);
}

/** The stage whose rules the tab follows: `from` of a closing tab, the stage itself otherwise. */
export const acting = (life: Life): Live | Exited => (life._tag === 'closing' ? life.from : life);

/** The input held for the tab; null — nothing is held. */
export const heldOf = (life: Life): Held | null => {
  const a = acting(life);
  return a._tag === 'falling' || a._tag === 'asleep' || a._tag === 'waking' ? a.held : null;
};

/** Input is held, not written: the tab sleeps, falls asleep or wakes. */
export const holds = (life: Life): boolean => {
  const a = acting(life)._tag;
  return a === 'falling' || a === 'asleep' || a === 'waking';
};

/** The tab is in `list`: the number of its process has been known. */
export const listed = (life: Life): boolean => acting(life)._tag !== 'starting';

/** No process: the tab sleeps. */
export const asleep = (life: Life): boolean => acting(life)._tag === 'asleep';

/** For the windows a tab sleeps from the moment its tree is being killed. */
export const sleepy = (life: Life): boolean => {
  const a = acting(life)._tag;
  return a === 'falling' || a === 'asleep';
};

/** The tab was closed by the command `kill`. */
export const closing = (life: Life): boolean => life._tag === 'closing';

/** A stage in words, for the journal. */
// (used by `move` below and by the owner of the tab)
export const lifeName = (life: Life): string => (life._tag === 'closing' ? `closing(${life.from._tag})` : life._tag);

/** The line of the journal for an edge that is not in the table: a defect of the daemon, never of the user. */
export const defectLine = (sid: string, life: Life, ev: LifeEvent): string =>
  `терминал ${sid}: ДЕФЕКТ — перехода жизни вкладки нет в таблице: ${lifeName(life)} + ${ev._tag}`;

/** `next` for a rule: the new stage and, for an edge that is not in the table, the line for the journal. */
export function move(
  t: { readonly sid: string; readonly life: Life },
  ev: LifeEvent,
): { life: Life; actions: Command[] } {
  const m = next(t.life, ev);
  return { life: m.life, actions: m.illegal ? [logLine(defectLine(t.sid, t.life, ev))] : [] };
}
