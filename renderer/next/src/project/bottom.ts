// The bottom line of the project window (docs/renderer-inventory.md P12, plan 1.5.0 §4.4): git at the left, at the right the
// time of the cache of the tab on the screen and the limits. Git and Limits are plugins and draw their own parts
// (`host.bottom`); two parts are the page's: "N need you" (#needYou), only while the panel at the left is hidden, because
// the list there says it, and the countdown of the cache (#cacheLeft).
// - #bottom is a place of the plugins (plugins/places.ts): the view gives it no children and controls none of its
//   attributes. So the two are put in by this mount, by hand, at the first list. Where a part stands is said by the sheet
//   (ui-kermach-project.css, `order`), not by who came first.
// - The line is hidden when it has no visible child, the rule of the loader too (loader.ts `visible`).
// - The body has the class `waiting` while a tab waits (d234: the Frame plugin makes the frame blink by it).
// - The countdown is drawn again every 15 s and with each change of the page; the texts come from the view, so a new
//   language draws them again.
// - The keys, the hints and what goes when there is less room: bottom-parts.ts.
// - The terminal area measures itself (terminal/fit.ts), so the page is not told whether the line is seen.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import type { Translator } from '../shared/i18n.ts';
import { STATES } from '../shared/states.ts';
import { workLine } from './bottom-parts.ts';
import { stateOf } from './tabrow.ts';
import type { Pane } from './tabs.ts';

/** The cache lives an hour after the last request (t2131, as the warm-up: WARM_MIN 50 < 60); the last 5 minutes warn. */
export const CACHE_TTL = 3600000;
export const CACHE_WARN = 5 * 60000;
export const CACHE_EVERY_MS = 15000;

/** What the countdown reads of the tab on the screen. */
export const CacheTab = Schema.Struct({
  kind: Schema.String,
  runs: Schema.String,
  alive: Schema.Boolean,
  state: Schema.String,
  stateAt: Schema.String,
  warmSentAt: Schema.Finite,
});
export type CacheTab = typeof CacheTab.Type;
/** The texts of the countdown; {n} in `left` is the minutes. */
export const CacheWords = Schema.Struct({
  left: Schema.String,
  gone: Schema.String,
  liveHint: Schema.String,
  goneHint: Schema.String,
});
export type CacheWords = typeof CacheWords.Type;

/** When the last request to Claude was made on the tab, in ms; 0 is no data. A turn going on is now. */
const cacheBase = (x: CacheTab, now: number): number => {
  if (!x.alive || !(x.kind === 'claude' || x.runs === 'claude')) return 0;
  if (x.state === 'working') return now;
  if (x.state !== 'done' && x.state !== 'waiting') return 0;
  const at = Date.parse(x.stateAt) || 0;
  return at ? Math.max(at, x.warmSentAt) : 0;
};

/** The label of the countdown: its text, its kind (`live`, `warn`, `gone`, '' none) and its hint. */
export const cacheLabel = (
  x: CacheTab | null,
  now: number,
  w: CacheWords,
): { text: string; kind: string; tip: string } => {
  const base = x ? cacheBase(x, now) : 0;
  if (!base) return { text: '', kind: '', tip: '' };
  const left = base + CACHE_TTL - now;
  if (left <= 0) return { text: w.gone, kind: 'gone', tip: w.goneHint };
  return {
    text: w.left.replace('{n}', String(Math.ceil(left / 60000))),
    kind: left < CACHE_WARN ? 'warn' : 'live',
    tip: w.liveHint,
  };
};

export const BottomArgs = Schema.Struct({
  /** "2 need you" and its hint; '' while the list says it, or when no tab does. */
  need: Schema.String,
  needHint: Schema.String,
  /** A tab of the strip waits. */
  waiting: Schema.Boolean,
  /** The tab on the screen, null when it is not a terminal. */
  tab: Schema.NullOr(CacheTab),
  words: CacheWords,
  /** The first list has come (or a terminal, when it was refused): before it the line is left to the plugins. */
  drawn: Schema.Boolean,
});
export type BottomArgs = typeof BottomArgs.Type;

/** The args of the line: the strip of the page, and how many tabs need the person when the list does not say it. */
export const bottomArgs = (
  strip: readonly Pane[],
  active: string,
  { t, n }: Translator,
  ready: boolean,
  needs: number,
): BottomArgs => {
  const agents = strip.filter((p) => !p.page);
  const open = agents.find((p) => p.sid === active);
  return {
    need: needs ? n('page.railNeed', needs, ['{n} waiting for you', '{n} waiting for you', '{n} waiting for you']) : '',
    needHint: needs
      ? n('page.needHint', needs, [
          '{n} tab is waiting for you. A press shows the list of the tabs.',
          '{n} tabs are waiting for you. A press shows the list of the tabs.',
          '{n} tabs are waiting for you. A press shows the list of the tabs.',
        ])
      : '',
    drawn: ready || agents.length > 0,
    // The frame blinks for an answer that is waited for, as before: not for an error, and not for a question of the main session.
    waiting: agents.some((p) => stateOf(p) === 'waiting' && !p.hushed),
    tab: open
      ? {
          kind: open.kind,
          runs: open.runs,
          alive: open.alive,
          state: open.state,
          stateAt: open.stateAt ?? '',
          warmSentAt: open.warmSentAt ?? 0,
        }
      : null,
    words: {
      left: t('page.cacheLeft', 'cache ≈ {n} min'),
      gone: t('page.cacheGone', 'cache reset'),
      liveHint: t(
        'page.cacheLiveHint',
        'While the cache is alive, your next message to the agent is cheaper and uses less of your limit. The time is approximate: usually an hour after the last answer, 5 minutes beyond the subscription limit. Warm-up extends the cache.',
      ),
      goneHint: t(
        'page.cacheGoneHint',
        'The cache has most likely been reset: your next message to the agent pays again for the whole conversation and uses more of your limit.',
      ),
    },
  };
};

const own = (line: HTMLElement, id: string) =>
  Array.from(line.children).find((c) => c.id === id) as HTMLElement | undefined;
/** The sign of "waiting for you" of the list, in the colour of the words beside it. */
const NEED_SIGN = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${STATES.waiting.svg.replaceAll('{c}', 'currentColor')}</svg>`;

/** Draws the two own parts of the line and its `hidden`; a part changes only when its words or look differ. */
export const paintBottom = (line: HTMLElement, doc: Document, a: BottomArgs, now: number, toList: () => void): void => {
  if (!a.drawn) return;
  let cache = own(line, 'cacheLeft');
  if (!cache) {
    cache = doc.createElement('div');
    cache.id = 'cacheLeft';
    cache.hidden = true;
    cache.dataset['part'] = '';
    cache.setAttribute('role', 'note');
    line.prepend(cache);
  }
  let need = own(line, 'needYou');
  if (!need) {
    need = doc.createElement('button');
    need.id = 'needYou';
    need.hidden = true;
    need.setAttribute('type', 'button');
    need.innerHTML = `${NEED_SIGN}<span></span>`;
    need.onclick = toList;
    line.prepend(need);
  }
  if (need.dataset['words'] !== a.need || need.dataset['tip'] !== a.needHint) {
    need.dataset['words'] = a.need;
    need.dataset['tip'] = a.needHint;
    need.lastElementChild!.textContent = a.need;
    need.setAttribute('aria-label', a.needHint);
    need.hidden = !a.need;
  }
  const { text, kind, tip } = cacheLabel(a.tab, now, a.words);
  if (cache.textContent !== text || cache.dataset['kind'] !== kind || cache.dataset['tip'] !== tip) {
    cache.textContent = text;
    cache.dataset['kind'] = kind;
    cache.dataset['tip'] = tip;
    cache.setAttribute('aria-label', `${text}. ${tip}`);
    cache.hidden = !text;
  }
  line.hidden = !Array.from(line.children).some((c) => !(c as HTMLElement).hidden);
  doc.body.classList.toggle('waiting', a.waiting);
};

/** What the line asks of the page: `list` to show the list of the tabs and go to it, `leave` to give the focus back. */
export type BottomTold = 'list' | 'leave';

/** #bottom: the line is drawn from the first list on, after each change of the page, and every 15 s for the countdown. */
export const BottomLine = Mount.makeStream(
  'BottomLine',
  { args: BottomArgs.fields },
  (node: HTMLElement, first, changes) =>
    Stream.callback<BottomTold>((queue: Queue.Queue<BottomTold, Cause.Done>) =>
      Effect.gen(function* () {
        let now = first;
        const tell = (told: BottomTold) => void Queue.offerUnsafe(queue, told);
        const paint = () => paintBottom(node, document, now, Date.now(), () => tell('list'));
        paint();
        const stop = workLine(node, () => tell('leave'));
        const timer = setInterval(paint, CACHE_EVERY_MS);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            clearInterval(timer);
            stop();
          }),
        );
        yield* changes.pipe(
          Stream.runForEach((next) =>
            Effect.sync(() => {
              now = next;
              paint();
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
