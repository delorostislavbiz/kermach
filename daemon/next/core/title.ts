// Pure core (plan 03 S7, step 5.8): what the tab does with its output before the screen — the title a program sets
// (OSC 0 or 2) as the topic of a Claude tab, and the first question of the console "who are you" (DA1), which the
// daemon answers. Ported from `onTitle` and `answerDa1` of the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers
// kept). No clock, no process, no screen.
// Tests: test/unit/core/title.test.mts; through the daemon — test/domain/tab.test.mts.
import { broadcast, persist, type Command } from './commands.ts';
import { DA1_QUERIES, TITLE_FRAME, TITLE_ICON } from './state-rules.ts';
import { tabInfo, type TabView } from './tab-info.ts';

export interface TitleStep {
  /** The new topic of the tab; undefined — it does not change. */
  readonly autoTitle?: string;
  readonly actions: readonly Command[];
}

const SAME: TitleStep = { actions: [] };

/**
 * A title from the program (OSC 0 or 2). Claude writes "<icon> <topic>": ✳ waits, ◐◑ works.
 * Only a title with an icon is taken, and one without: this filters out the program name and the path that ConPTY and cmd set,
 * and the empty title at exit. The icon changes once a second — updated is sent only when the topic became different.
 */
export function topicStep(t: TabView & { readonly agent: string }, title: string): TitleStep {
  // The title of Codex and of the other agents of the catalogue serves only the state (t86, t334).
  if (t.agent && t.agent !== 'claude') return SAME;
  // A Braille spinner frame anywhere in the title is an animation frame, not a topic (t333).
  if (TITLE_FRAME.test(title)) return SAME;
  const m = TITLE_ICON.exec(String(title).trim());
  if (!m || m[1] === t.desc.autoTitle) return SAME;
  const autoTitle = m[1]!;
  return {
    autoTitle,
    actions: [persist(), broadcast({ ev: 'updated', session: tabInfo({ ...t, desc: { ...t.desc, autoTitle } }) })],
  };
}

export interface Da1Step {
  /** The output without the question. */
  readonly out: string;
  /** The start of a question cut between two pieces of output: held until the next piece. */
  readonly tail: string;
  /** Until when the daemon still answers, ms; 0 — the question is not the daemon's any more. */
  readonly until: number;
  /** The question was there: the answer has to be written to the process. */
  readonly reply: boolean;
}

/**
 * At start the console asks the terminal "who are you" (DA1) and for up to 3 s does not let the output of the program through until it gets an answer.
 * There may be no window at that moment — the daemon answers. The question is cut out of the output: otherwise the window would answer a second time.
 * Only the first question — the console asks it; the next ones are asked by programs, and the window answers them.
 */
export function da1Step(tail: string, d: string, now: number, until: number): Da1Step {
  const t = tail + d;
  if (now > until) return { out: t, tail: '', until: 0, reply: false };
  for (let i = t.indexOf('\x1b'); i !== -1; i = t.indexOf('\x1b', i + 1)) {
    const q = DA1_QUERIES.find((x) => t.startsWith(x, i));
    if (q) return { out: t.slice(0, i) + t.slice(i + q.length), tail: '', until: 0, reply: true };
    // The question is split between two pieces of output — hold its start until the next piece.
    const rest = t.slice(i);
    if (DA1_QUERIES.some((x) => x.length > rest.length && x.startsWith(rest)))
      return { out: t.slice(0, i), tail: rest, until, reply: false };
  }
  return { out: t, tail: '', until, reply: false };
}
