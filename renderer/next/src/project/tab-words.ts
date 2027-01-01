// What a row of the list of tabs says under the name (plan 1.5.0 §4.3 point 3), and in which group it stands. The words come
// from what main has: the state and its time, what the agent asks for, the question at the end of an answer. Without a
// drawing, so that the page, the hint and the tests have the same words.
import { asksNow, type Need, needOf } from '../../../../main/tab-need.ts';
import { msg, type Text, type Translator } from '../shared/i18n.ts';
import { isState, type StateName, stateWord } from '../shared/states.ts';

/** What the words need of a tab: of a pane and of a tab in the background. */
export interface RowFacts {
  readonly state: string;
  readonly alive?: boolean | undefined;
  readonly connecting?: boolean | undefined;
  readonly lost?: boolean | undefined;
  readonly failed?: boolean | undefined;
  /** Why it did not start. */
  readonly why?: string | undefined;
  /** When the state was told, as main has it (ISO); without it the words have no time. */
  readonly stateAt?: string | undefined;
  /** The tool the agent asks permission for; `AskUserQuestion` is a question. */
  readonly perm?: string | undefined;
  readonly unseen?: boolean | undefined;
  readonly hushed?: boolean | undefined;
  readonly asks?: boolean | undefined;
}

/** The sign of a row: a state, or the two that are not one. '' is a plain terminal: the sign of its kind. */
export type RowSign = StateName | 'connecting' | '';
export interface RowWords {
  readonly sign: RowSign;
  /** '' for a plain terminal. */
  readonly words: string;
}

/** The tools that run a command: Claude's, Codex's and those of the other agents. */
const RUNS = new Set([
  'bash',
  'powershell',
  'shell',
  'local_shell',
  'exec_command',
  'run_shell_command',
  'run_command',
]);

const COMMAND = msg('page.rowCommand', 'Asks to run a command');
const PERMISSION = msg('page.rowPermission', 'Asks for permission');
const QUESTION = msg('page.rowQuestion', 'Asks a question');
const WAITS = msg('page.rowWaits', 'Waits for your answer');
const ENDED = msg('page.rowEnded', 'Ended with a question');
const MAIN = msg('page.rowMain', 'Waits for the main session');
const STOPPED = msg('page.rowError', 'Stopped with an error');
const FAILED = msg('page.rowFailed', 'Did not start');

/** What a waiting tab asks for. */
const askedFor = (perm: string | undefined): Text =>
  !perm ? WAITS : perm === 'AskUserQuestion' ? QUESTION : RUNS.has(perm.toLowerCase()) ? COMMAND : PERMISSION;

const MIN = 60_000;
/** How long ago, as the words count it: minutes, from an hour hours, from two days days. Never seconds: the clock goes by 15 of them. */
export const ageParts = (at: string | undefined, now: number): readonly ['min' | 'h' | 'd', number] | null => {
  const ms = at ? now - Date.parse(at) : Number.NaN;
  if (!(ms >= MIN)) return null;
  const min = Math.floor(ms / MIN);
  if (min < 60) return ['min', min];
  const h = Math.floor(min / 60);
  return h < 48 ? ['h', h] : ['d', Math.floor(h / 24)];
};
/** "3 min", "2 h", "4 d"; '' for less than a minute and for no time. */
const ageOf = ({ t }: Translator, at: string | undefined, now: number): string => {
  const [unit, n] = ageParts(at, now) ?? ['', 0];
  if (unit === 'min') return t('page.ageMin', '{n} min', { n });
  if (unit === 'h') return t('page.ageHour', '{n} h', { n });
  return unit === 'd' ? t('page.ageDay', '{n} d', { n }) : '';
};

/** The state as the table of the states has it, from what is known of the tab; '' none. */
const signOf = (x: RowFacts): RowSign => {
  if (x.failed) return 'failed';
  if (x.lost) return 'lost';
  if (x.connecting) return 'connecting';
  if (x.alive === false) return x.state === 'error' ? 'error' : 'exited';
  return isState(x.state) ? x.state : '';
};

/** The group of a row. A tab that waits for its start and one that ended are quiet; a lost link moves no row. */
export const groupOf = (x: RowFacts): Need =>
  x.connecting ? 'quiet' : needOf(x.alive === false && !x.failed && x.state !== 'error' ? { state: 'exited' } : x);

/** Whether the reason main wrote says already that the tab did not start (t349, main/terminals/service.ts). */
const isWhole = (tr: Translator, why: string): boolean => {
  const { t } = tr;
  return [
    stateWord(tr, 'failed'),
    t('term.untrustedShort', 'The folder is not trusted'),
    t('term.reopenFail', 'Could not restart: {why}', { why: '' }),
    t('term.reviveFail', 'Did not restart: {err}', { err: '' }),
  ].some((start) => why.toLowerCase().startsWith(start.toLowerCase()));
};

/** The sign and the words of a tab. `now` in ms; `bg`: it is in the background, and says so when it needs the person. */
export const rowWords = (tr: Translator, x: RowFacts, now: number, bg = false): RowWords => {
  const { t, say } = tr;
  const sign = signOf(x);
  const you = (words: string): string =>
    bg && groupOf(x) === 'you' ? t('page.rowBg', '{what}, in background', { what: words }) : words;
  switch (sign) {
    case 'connecting':
      return { sign, words: t('page.rowConnecting', 'Connecting…') };
    case 'lost':
      return { sign, words: t('page.rowLost', 'No connection') };
    case 'failed': {
      const why = x.why ?? '';
      if (!why) return { sign, words: you(say(FAILED)) };
      return {
        sign,
        words: you(isWhole(tr, why) ? why : t('page.rowWhy', '{what}: {why}', { what: say(FAILED), why })),
      };
    }
    case 'error':
      return { sign, words: you(say(STOPPED)) };
    case 'waiting':
      return x.hushed ? { sign: 'working', words: say(MAIN) } : { sign, words: you(say(askedFor(x.perm))) };
    case 'working': {
      const time = ageOf(tr, x.stateAt, now);
      const what = t('page.rowWorking', 'Working');
      return { sign, words: time ? t('page.rowFor', '{what}, {time}', { what, time }) : what };
    }
    case 'done':
    case 'exited': {
      if (sign === 'done' && asksNow(x))
        return x.hushed ? { sign: 'working', words: say(MAIN) } : { sign: 'waiting', words: you(say(ENDED)) };
      const time = ageOf(tr, x.stateAt, now);
      const what = sign === 'done' ? t('page.rowReady', 'Ready') : t('page.rowFinished', 'Finished');
      return { sign, words: time ? t('page.rowAgo', '{what}, {time} ago', { what, time }) : what };
    }
    default:
      return { sign: '', words: '' };
  }
};

/** A finished tab that the person has not opened yet has a bold name, as those that need the person. */
export const isBold = (x: RowFacts): boolean => groupOf(x) === 'you' || (x.state === 'done' && !!x.unseen);

/** The agent of a tab, by the kind of its own tabs; '' for a plain terminal. One started by hand in a terminal counts. */
export const agentKind = (x: { readonly kind: string; readonly runs?: string | undefined }): string => {
  const kind = x.runs || x.kind;
  return kind.startsWith('agent:') || kind === 'claude' || kind === 'codex' || kind === 'credits' ? kind : '';
};
/** The name of the agent at the right of a row; '' for a plain terminal. */
export const agentOf = (x: {
  readonly kind: string;
  readonly runs?: string | undefined;
  readonly agentName?: string | undefined;
}): string =>
  x.agentName ??
  ({ claude: 'Claude', codex: 'Codex', credits: 'Claude Agent' } as Readonly<Record<string, string>>)[
    x.runs || x.kind
  ] ??
  '';
