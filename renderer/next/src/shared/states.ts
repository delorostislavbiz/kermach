// The terminal states (docs/renderer-inventory.md S5: the daemon's codes, t13): the colour, the drawing and the words, from
// renderer/states.js. One table for both windows. The words are the same as STATE_WORDS of main. The signs are drawn after
// Lucide (ISC licence, THIRD-PARTY-NOTICES.txt; docs/design/README.md "Signs and marks"): a state is a shape and words, never
// a colour alone. The turn of the ring (`k-turn`) is in renderer/ui-kermach.css.
import type { Html } from 'effect/ui/html';
import { msg, type Text, type Translator } from './i18n.ts';
import { colorOf, NEED, type LookValue } from './look.ts';
import { drawing } from './svg.ts';

type State = {
  /** The colour without a theme (Termius Dark). */
  readonly base: string;
  /** The colours of a theme to take, the first it has (a theme may have no `ok`). */
  readonly role: readonly string[];
  /** For a count: 1, 2, 5. */
  readonly words: readonly [Text, Text, Text];
  /** viewBox 0 0 24 24; {c} is the colour. */
  readonly svg: string;
};
/** Lines as Lucide has them: 2 wide, round. */
const lines = (d: string, cls = ''): string =>
  `<path${cls && ` class="${cls}"`} d="${d}" fill="none" stroke="{c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
/** `loader-circle`: the most of a ring. */
const RING = 'M21 12a9 9 0 1 1-6.219-8.56';
/** `octagon-x`. */
const STOPPED = lines('M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86zM15 9l-6 6M9 9l6 6');
/** `message-square-warning` filled: its outline with the line around it, and the mark as two holes. */
const BUBBLE =
  '<path d="M5 2h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7.41l-3.7 3.7A1 1 0 0 1 2 21V5a3 3 0 0 1 3-3zM12 6a1 1 0 0 0-1 1v2a1 1 0 0 0 2 0V7a1 1 0 0 0-1-1zM12 12a1 1 0 0 0 0 2a1 1 0 0 0 0-2z" fill="{c}" fill-rule="evenodd"/>';

export const STATES = {
  waiting: {
    base: NEED,
    role: ['warn'],
    words: [
      msg('states.trebuetOtveta', 'needs a reply'),
      msg('states.trebuyutOtveta', 'need a reply'),
      msg('states.trebuyutOtveta', 'need a reply'),
    ],
    svg: BUBBLE,
  },
  error: {
    base: '#F24E50',
    role: ['danger'],
    words: [msg('states.oshibka', 'error'), msg('states.oshibki', 'errors'), msg('states.oshibok', 'errors')],
    svg: STOPPED,
  },
  working: {
    base: '#41D68A',
    role: ['ok', 'accent'],
    words: [msg('states.rabotaet', 'working'), msg('states.rabotayut', 'working'), msg('states.rabotayut', 'working')],
    svg: lines(RING, 'k-turn'),
  },
  done: {
    base: '#8D91A5',
    role: ['muted'],
    words: [msg('states.gotov', 'ready'), msg('states.gotovy', 'ready'), msg('states.gotovy', 'ready')],
    svg: lines('M20 6L9 17l-5-5'),
  },
  exited: {
    base: '#8D91A5',
    role: ['muted'],
    words: [
      msg('states.zavershen', 'finished'),
      msg('states.zaversheny', 'finished'),
      msg('states.zaversheny', 'finished'),
    ],
    svg: lines('M18.36 6.64a9 9 0 1 1-12.73 0M12 2v10'),
  },
  // Not a state of a terminal but of a tab: it did not start (t349). Not in the totals of a project.
  failed: {
    base: '#F24E50',
    role: ['danger'],
    words: [
      msg('states.neZapustilsya', 'failed to start'),
      msg('states.neZapustilis', 'failed to start'),
      msg('states.neZapustilis', 'failed to start'),
    ],
    svg: STOPPED,
  },
  // A state of the window: the connection to the daemon is lost (t107). Not in the totals either.
  lost: {
    base: '#F24E50',
    role: ['danger'],
    words: [
      msg('states.netSvyazi', 'no connection'),
      msg('states.netSvyazi', 'no connection'),
      msg('states.netSvyazi', 'no connection'),
    ],
    svg: lines(
      'M19 5l3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4zM7.5 13.5L10 11M10.5 16.5L13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0z',
    ),
  },
} as const satisfies Record<string, State>;
export type StateName = keyof typeof STATES;
/** The states of a terminal, what waits for the person first. */
export const ORDER = ['waiting', 'error', 'working', 'done', 'exited'] as const satisfies readonly StateName[];
/** Whether a code from the daemon is a state of the table. */
export const isState = (code: string): code is StateName => Object.hasOwn(STATES, code);

/** The word for one terminal, or for `count` of them. */
export const stateWord = (tr: Translator, name: StateName, count?: number): string =>
  tr.say(STATES[name].words[count === undefined ? 0 : tr.form(count)]);
export const stateColor = (look: LookValue, name: StateName): string => {
  const s: State = STATES[name];
  for (const r of s.role) {
    const c = colorOf(look, r);
    if (c) return c;
  }
  return s.base;
};
const signSvg = <M>(h: Html.H<M>, size?: number) =>
  h.el('svg').attrs({
    class: 'sg',
    ...(size && { width: String(size), height: String(size) }),
    viewBox: '0 0 24 24',
    'aria-hidden': 'true',
  });
/** The sign of a state in the colour of the theme; `size` in px, or none when a sheet gives it. */
export const stateSign = <M>(h: Html.H<M>, look: LookValue, name: StateName, size?: number) =>
  signSvg(h, size).children(...drawing(h, STATES[name].svg.replaceAll('{c}', stateColor(look, name))));
/** The ring of a tab that waits for its start: that of "working", quiet, and it stands still. */
export const connectingSign = <M>(h: Html.H<M>, look: LookValue, size?: number) =>
  signSvg(h, size).children(...drawing(h, lines(RING).replaceAll('{c}', stateColor(look, 'done'))));
