// The bottom line of the project window (docs/renderer-inventory.md P12), from renderer/project-page.js `paintCache` and
// the end of `paint` (:189-217, :917-929): the cache countdown of the tab on the screen first, the items of the plugins
// (Limits, Git: `host.bottom`), and the counter of the terminals last ("N terminals · N waiting for you").
// - #bottom is a place of the plugins (plugins/places.ts): the view gives it no children and controls none of its
//   attributes. So the two own items are put in by this mount, by hand, as the legacy page puts them: #cacheLeft first,
//   #tabCount last (the style sheets know them by their ids, `#bottom > #tabCount` in ui-kermach-project.css), and at the
//   first list, not before (project-page.js:192, :921): by then the plugins have put in theirs, and these stand between
//   the two.
// - The line is hidden when it has no visible child, the rule of the loader too (loader.ts `visible`).
// - The body has the class `waiting` while a tab waits (d234: the Frame plugin makes the frame blink by it).
// - The countdown is drawn again every 15 s and with each change of the page; the texts come from the view, so a new
//   language draws them again.
// - The terminal area measures itself (terminal/fit.ts), so the page is not told whether the line is seen.
import { Effect, Schema, Stream } from 'effect';
import { Component, Mount } from 'effect/ui';
import type { Translator } from '../shared/i18n.ts';
import type { Pane } from './tabs.ts';
import { paneNeed, stateOf } from './tabrow.ts';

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
  /** "2 terminals · 1 waiting for you"; `terms` the live ones, 0 hides it. */
  count: Schema.String,
  terms: Schema.Finite,
  /** A tab of the strip waits. */
  waiting: Schema.Boolean,
  /** The tab on the screen, null when it is not a terminal. */
  tab: Schema.NullOr(CacheTab),
  words: CacheWords,
  /** The first list has come (or a terminal, when it was refused): before it the line is left to the plugins. */
  drawn: Schema.Boolean,
});
export type BottomArgs = typeof BottomArgs.Type;

/** The args of the line: the strip of the page (the same panes as the count over the list, tab-list.ts `liveCount`). */
export const bottomArgs = (
  strip: readonly Pane[],
  active: string,
  { t, form }: Translator,
  ready: boolean,
): BottomArgs => {
  const agents = strip.filter((p) => !p.page);
  // Ended tabs are not counted (d407, t1274).
  const terms = agents.filter((p) => p.alive).length;
  const need = agents.filter((p) => paneNeed(p) === 'you').length;
  const word = [
    t('page.tabCount.one', '{n} terminal', { n: terms }),
    t('page.tabCount.few', '{n} terminals', { n: terms }),
    t('page.tabCount.many', '{n} terminals', { n: terms }),
  ][form(terms)];
  const open = agents.find((p) => p.sid === active);
  return {
    count: need ? `${word} · ${t('page.tabCount.waiting', '{n} waiting for you', { n: need })}` : (word ?? ''),
    terms,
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

/** What the paint needs of an element and of the document. */
type Item = {
  id: string;
  hidden: boolean;
  textContent: string | null;
  title: string;
  dataset: Record<string, string | undefined>;
  style: { color: string; marginLeft: string };
};
type Line = Item & {
  readonly children: ArrayLike<Item>;
  prepend: (c: Item) => void;
  append: (c: Item) => void;
};
type Doc = {
  createElement: (tag: 'div') => Item;
  body: { classList: { toggle: (c: string, on: boolean) => unknown } };
};

const own = (line: Line, id: string): Item | undefined => Array.from(line.children).find((c) => c.id === id);

/** Draws the two own items of the line and its `hidden`; an item changes only when its text or look differs. */
export const paintBottom = (line: Line, doc: Doc, a: BottomArgs, now: number): void => {
  if (!a.drawn) return;
  let cache = own(line, 'cacheLeft');
  if (!cache) {
    cache = doc.createElement('div');
    cache.id = 'cacheLeft';
    cache.hidden = true;
    line.prepend(cache);
  }
  let count = own(line, 'tabCount');
  if (!count) {
    count = doc.createElement('div');
    count.id = 'tabCount';
    count.style.marginLeft = 'auto';
    line.append(count);
  }
  if (count.textContent !== a.count) count.textContent = a.count;
  count.hidden = !a.terms;
  const { text, kind, tip } = cacheLabel(a.tab, now, a.words);
  if (cache.textContent !== text || cache.dataset['kind'] !== kind || cache.title !== tip) {
    cache.textContent = text;
    cache.dataset['kind'] = kind;
    cache.title = tip;
    cache.style.color = kind === 'warn' ? '#E0A040' : '';
    cache.hidden = !text;
  }
  line.hidden = !Array.from(line.children).some((c) => !c.hidden);
  doc.body.classList.toggle('waiting', a.waiting);
};

/** #bottom: the line is drawn from the first list on, after each change of the page, and every 15 s for the countdown. */
export const BottomLine = Mount.make('BottomLine', { args: BottomArgs.fields }, (node: HTMLElement, first, changes) =>
  Effect.gen(function* () {
    let now = first;
    const paint = () => paintBottom(node as never, document as never, now, Date.now());
    paint();
    const timer = setInterval(paint, CACHE_EVERY_MS);
    yield* Effect.addFinalizer(() => Effect.sync(() => clearInterval(timer)));
    yield* changes.pipe(
      Stream.runForEach((next) =>
        Effect.sync(() => {
          now = next;
          paint();
        }),
      ),
      Effect.forkScoped,
    );
    return Component.noop;
  }),
);
