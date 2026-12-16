// The terminal states (docs/renderer-inventory.md S5: the daemon's codes, t13): the colour, the drawing and the words, from
// renderer/states.js. One table for both windows. The words are the same as STATE_WORDS of main. The animations of the
// dots (`k-ring`, `k-breathe`) are in renderer/ui-kermach.css.
import type { Html } from 'effect/ui/html';
import { msg, type Text, type Translator } from './i18n.ts';
import { colorOf, NEED, type LookValue } from './look.ts';
import { drawing } from './svg.ts';

type State = {
  /** The colour without a theme (Termius Dark). */
  readonly base: string;
  /** The colours of a theme to take, the first it has (the schemes have no `ok`). */
  readonly role: readonly string[];
  /** For a count: 1, 2, 5. */
  readonly words: readonly [Text, Text, Text];
  /** viewBox 0 0 12 12; {c} is the colour. */
  readonly svg: string;
};
const RING = '<circle cx="6" cy="6" r="2.5" fill="none" stroke="{c}" stroke-width="1"/>';

export const STATES = {
  waiting: {
    base: NEED,
    role: ['warn'],
    words: [
      msg('states.trebuetOtveta', 'needs a reply'),
      msg('states.trebuyutOtveta', 'need a reply'),
      msg('states.trebuyutOtveta', 'need a reply'),
    ],
    svg: '<circle class="k-breathe" cx="6" cy="6" r="3" fill="{c}"/>',
  },
  error: {
    base: '#F24E50',
    role: ['danger'],
    words: [msg('states.oshibka', 'error'), msg('states.oshibki', 'errors'), msg('states.oshibok', 'errors')],
    svg: '<path d="M3 3l6 6M9 3l-6 6" stroke="{c}" stroke-width="1.8" stroke-linecap="round"/>',
  },
  working: {
    base: '#41D68A',
    role: ['ok', 'accent'],
    words: [msg('states.rabotaet', 'working'), msg('states.rabotayut', 'working'), msg('states.rabotayut', 'working')],
    svg: '<circle class="k-ring" cx="6" cy="6" r="3" fill="{c}"/><circle cx="6" cy="6" r="3" fill="{c}"/>',
  },
  done: {
    base: '#8D91A5',
    role: ['muted'],
    words: [msg('states.gotov', 'ready'), msg('states.gotovy', 'ready'), msg('states.gotovy', 'ready')],
    svg: RING,
  },
  exited: {
    base: '#8D91A5',
    role: ['muted'],
    words: [
      msg('states.zavershen', 'finished'),
      msg('states.zaversheny', 'finished'),
      msg('states.zaversheny', 'finished'),
    ],
    svg: RING,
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
    svg: '<circle cx="6" cy="6" r="4.6" fill="none" stroke="{c}" stroke-width="1.4"/><path d="M6 3.4v3.2" stroke="{c}" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="8.6" r=".9" fill="{c}"/>',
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
    svg: '<path d="M2.5 6h2M7.5 6h2M5 3.5L7 8.5" fill="none" stroke="{c}" stroke-width="1.6" stroke-linecap="round"/>',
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
/** The shapes of the state's icon in the theme's colour, to be put into an `h.svg` with viewBox 0 0 12 12. */
export const stateShapes = <M>(h: Html.H<M>, look: LookValue, name: StateName) =>
  drawing(h, STATES[name].svg.replaceAll('{c}', stateColor(look, name)));
