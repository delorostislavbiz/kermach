// What the project page has of its tabs (docs/renderer-inventory.md P19, P20, P22, P23, P24, P25, P36, P37, P38), from
// renderer/project-page.js `sync`, `show`, `dropTab`, `walkRecent`, `stepTab`, `moveTab`, `markSeen` and the events of a
// tab: which tabs have a pane, which one is shown, the walk of Ctrl+Tab, and what is written in them.
// The layout (P19 inside a part, P36 inside a part as the walk of request 10) is layout.ts.
// A page tab (`host.pages.addTab`, request 16) is a pane with `page`: main does not have it, so a list keeps it, a lost
// link does not end it, and main's order does not hold it. It stands in the strip at its place `pos` (`ordered`).
// The panes stay in the order they came and are never moved: an xterm is not made again by a new order of the tabs
// (docs/renderer-design.md §5.5). The order of the tabs themselves is that of the list.
import { Schema } from 'effect';
import { conversations, type Tab, WarmLast } from '../adapter/terminals.ts';

/**
 * What a page tab has that a terminal has not: its place in the strip, its address, an agent at work in it (t1961), and
 * whether its plugin takes a colour and an icon (`look`, P17).
 */
export const PageOf = Schema.Struct({
  pos: Schema.Finite,
  url: Schema.String,
  busy: Schema.Boolean,
  look: Schema.optional(Schema.Literal(true)),
});
/** The place "always at the end" (`pos: Infinity` of a plugin): larger than any strip. */
export const PAGE_END = Number.MAX_SAFE_INTEGER;
export type PageOf = typeof PageOf.Type;

export const Pane = Schema.Struct({
  sid: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  /** The colour and the agent run by hand, for the colour of the tab (P11). */
  color: Schema.String,
  runs: Schema.String,
  /** The icon and the signs after the name (P14). */
  icon: Schema.String,
  bypass: Schema.Boolean,
  warm: Schema.Boolean,
  warmLast: Schema.NullOr(WarmLast),
  /** For the item "Context window" of its menu (P17, P32). */
  ctxWin: Schema.String,
  ctxRun: Schema.String,
  card: Schema.Boolean,
  state: Schema.String,
  alive: Schema.Boolean,
  connecting: Schema.Boolean,
  /** It did not start (t349): its state is `failed`, not the end of a program. */
  failed: Schema.Boolean,
  /** Written in the terminal when it changes; '' is nothing. */
  notice: Schema.String,
  /** Why it did not start (t349), for the tooltip of its state; absent: it did. Other words may take the place of `notice`. */
  why: Schema.optional(Schema.String),
  /** The link to the daemon broke while the tab was attached. */
  lost: Schema.Boolean,
  /** How many times the link came back for it: with each the tab is attached again. */
  link: Schema.Finite,
  /** A page tab of a plugin; absent: a terminal. */
  page: Schema.optional(PageOf),
  /**
   * For the cache countdown of the bottom line (P12, t2131): when the last turn ended (ISO), and the latest warm-up sent
   * (ms), which a later `warmLast` of another kind does not take away (project-page.js:2230); absent: none.
   */
  stateAt: Schema.optional(Schema.String),
  warmSentAt: Schema.optional(Schema.Finite),
  claudeSessionId: Schema.optional(Schema.String),
  codexSessionId: Schema.optional(Schema.String),
  /** Its agent understands images (the browser's agents, t1474); absent: no. */
  pics: Schema.optional(Schema.Boolean),
  /** For the rule "who needs the person" (main/tab-need.ts); absent: no. */
  unseen: Schema.optional(Schema.Boolean),
  hushed: Schema.optional(Schema.Boolean),
  asks: Schema.optional(Schema.Boolean),
  /** For its row: the tool a waiting agent asks permission for, the name of a system agent, a look of its own. */
  perm: Schema.optional(Schema.String),
  agentName: Schema.optional(Schema.String),
  ownLook: Schema.optional(Schema.Boolean),
});
export type Pane = typeof Pane.Type;
/** A page tab of a plugin, not a terminal. */
export const isPage = (p: Pane | undefined): boolean => !!p?.page;

/** The Ctrl+Tab walk while Ctrl is held: the tabs in the order it goes, the one chosen, and the one it began on. */
export const Walk = Schema.Struct({
  list: Schema.Array(Schema.String),
  i: Schema.Finite,
  from: Schema.String,
});
export type Walk = typeof Walk.Type;

/** A live tab in the background, as its row of "in background: N" and of the group "In background" needs it (P23). */
export const Bg = Schema.Struct({
  sid: Schema.String,
  title: Schema.String,
  state: Schema.String,
  kind: Schema.String,
  unseen: Schema.optional(Schema.Boolean),
  hushed: Schema.optional(Schema.Boolean),
  asks: Schema.optional(Schema.Boolean),
  /** For its row: the tool a waiting agent asks permission for, the name of a system agent, a look of its own. */
  perm: Schema.optional(Schema.String),
  agentName: Schema.optional(Schema.String),
  runs: Schema.optional(Schema.String),
  stateAt: Schema.optional(Schema.String),
  /** How many shown terminals are before it in the list: its place among them in "Needs you". */
  after: Schema.optional(Schema.Finite),
});
export type Bg = typeof Bg.Type;

export const Tabs = Schema.Struct({
  panes: Schema.Array(Pane),
  /** The sids in the order of the last list. */
  order: Schema.Array(Schema.String),
  /** The tab on the screen, '' none. */
  active: Schema.String,
  /** The tabs that were on the screen, the last one at the end. */
  recent: Schema.Array(Schema.String),
  /** The agent chosen last: a screenshot goes to it (B5, the legacy `lastAgent`). One that Ctrl+Tab only passed is not (divergence: D-060). */
  agent: Schema.String,
  /** A tab that main asked to show before the list had it. */
  wanted: Schema.String,
  /** Tabs gone to the background that a list on its way may still have as shown. */
  leaving: Schema.Array(Schema.String),
  /** The live tabs in the background, in the order of the list (project-page.js:2215). */
  background: Schema.Array(Bg),
  /** The walk of Ctrl+Tab, null when there is none. */
  walk: Schema.NullOr(Walk),
  /** The tab the daemon was last told about as looked at (t1470), '' none. */
  seen: Schema.String,
  /**
   * Tabs this window closes or has closed (the legacy `closing`): a list does not bring them back, and their end writes
   * no "exited". A refusal of main takes the sid out again.
   */
  closing: Schema.Array(Schema.String),
});
export type Tabs = typeof Tabs.Type;
export const NO_TABS: Tabs = {
  panes: [],
  order: [],
  active: '',
  recent: [],
  agent: '',
  wanted: '',
  leaving: [],
  background: [],
  walk: null,
  seen: '',
  closing: [],
};

const has = (panes: readonly Pane[], sid: string): boolean => panes.some((p) => p.sid === sid);
const without = (sids: readonly string[], sid: string): readonly string[] => sids.filter((s) => s !== sid);
/**
 * The tabs as the strip has them (`ordered`, t133): the terminals in the order of the list, then the ones with a pane that
 * left it; each page tab at its place, or at the end when there are fewer tabs than its place. `moved` counts in it.
 */
export const strip = (now: Tabs): readonly string[] => {
  const terms = now.panes.filter((p) => !p.page);
  const out = [
    ...now.order.filter((sid) => terms.some((p) => p.sid === sid)),
    ...terms.map((p) => p.sid).filter((sid) => !now.order.includes(sid)),
  ];
  const pages = now.panes.filter((p) => p.page).sort((a, b) => (a.page?.pos ?? 0) - (b.page?.pos ?? 0) || 0);
  for (const p of pages) out.splice(Math.min(p.page?.pos ?? out.length, out.length), 0, p.sid);
  return out;
};
/** The panes in the order of the strip and of the list. */
export const inStrip = (now: Tabs): readonly Pane[] =>
  strip(now).flatMap((sid) => now.panes.filter((p) => p.sid === sid));
/** Tab `sid` was shown: an agent that understands images is the one shown last (project-page.js:591, :709). */
export const noted = (now: Tabs, sid: string): Tabs =>
  now.agent !== sid && now.panes.some((p) => p.sid === sid && p.pics) ? { ...now, agent: sid } : now;
/** `sid` is on the screen, '' none. A choice of the person or of main ends a walk, as the legacy `show`. */
const onScreen = (now: Tabs, sid: string): Tabs =>
  noted({ ...now, walk: null, active: sid, recent: sid ? [...without(now.recent, sid), sid] : now.recent }, sid);
const changePane = (now: Tabs, sid: string, change: (p: Pane) => Pane): Tabs => ({
  ...now,
  panes: now.panes.map((p) => (p.sid === sid ? change(p) : p)),
});

/** When the warm-up of `last` was sent; 0 when it was not. */
const sentAt = (last: Tab['warmLast']): number => (last && last.how === 'sent' ? Number(last.at) || 0 : 0);
/** The two times of the cache countdown a tab of the list gives; none is no key. */
const cacheTimes = (tab: Tab, before: number) => {
  const warmSentAt = Math.max(before, sentAt(tab.warmLast));
  return { ...(tab.stateAt ? { stateAt: tab.stateAt } : {}), ...(warmSentAt ? { warmSentAt } : {}) };
};

/** What the row of a tab reads beside the state, each only when it is so (main/tab-need.ts, tab-words.ts). */
const rowFacts = (t: Pick<Tab, 'unseen' | 'hushed' | 'asks' | 'perm' | 'agentName'>) => ({
  ...(t.unseen ? { unseen: true } : {}),
  ...(t.hushed ? { hushed: true } : {}),
  ...(t.asks ? { asks: true } : {}),
  ...(t.perm ? { perm: t.perm } : {}),
  ...(t.agentName ? { agentName: t.agentName } : {}),
});

/** A pane after a new list in which its tab is `tab`. */
const relisted = (p: Pane, tab: Tab | undefined): Pane => {
  // The daemon does not have it any more: after a lost link this is how its end is told.
  if (!tab) return p.lost ? { ...p, lost: false, alive: false } : p;
  const { title, color, runs, icon, bypass, warm, warmLast, ctxWin, ctxRun, card, state, connecting } = tab;
  const { claudeSessionId: _c, codexSessionId: _x, stateAt: _s, warmSentAt: before, pics: _p, ...kept } = p;
  const { unseen: _u, hushed: _h, asks: _a, perm: _r, agentName: _n, ownLook: _l, ...rest } = kept;
  p = {
    ...rest,
    ...conversations(tab),
    ...cacheTimes(tab, before ?? 0),
    ...(tab.pics ? { pics: true } : {}),
    ...rowFacts(tab),
    ...(tab.ownLook ? { ownLook: true } : {}),
  };
  const look = { title, color, runs, icon, bypass, warm, warmLast, ctxWin, ctxRun, card };
  // The words on the lost link are forgotten, so that a second loss writes them again.
  if (p.lost && tab.alive)
    return { ...p, ...look, state, connecting, alive: true, lost: false, link: p.link + 1, notice: '' };
  // The end of a program is told by its own event; the list tells only why a tab did not start.
  const notice = !tab.alive && tab.failed ? tab.notice : p.notice;
  const failed = p.failed || (!tab.alive && tab.failed);
  const why = !tab.alive && tab.failed ? { why: tab.notice } : {};
  return { ...p, ...look, state, connecting, alive: p.alive && tab.alive, failed, ...why, lost: false, notice };
};
export const paneOf = ({
  sid,
  kind,
  title,
  color,
  runs,
  icon,
  bypass,
  warm,
  warmLast,
  ctxWin,
  ctxRun,
  card,
  state,
  alive,
  connecting,
  failed,
  notice,
  ...ids
}: Tab): Pane => ({
  sid,
  kind,
  title,
  color,
  runs,
  icon,
  bypass,
  warm,
  warmLast,
  ctxWin,
  ctxRun,
  card,
  state,
  alive,
  connecting,
  failed: !alive && failed,
  notice: alive ? '' : notice,
  ...(!alive && failed && { why: notice }),
  lost: false,
  link: 0,
  ...cacheTimes({ warmLast, ...ids } as Tab, 0),
  ...conversations(ids),
  ...(ids.pics ? { pics: true } : {}),
  ...rowFacts(ids),
  ...(ids.ownLook ? { ownLook: true } : {}),
});

/**
 * The tabs of a new list, before one of them is chosen. It came, so the link is there. A tab on the screen that is gone
 * leaves `active` empty. `making`: a new tab was held back, it may be the one that `term:create` makes now; until it is known
 * no tab that waits for its start is taken out (the legacy `sync` stops there).
 */
export const taken = (now: Tabs, list: readonly Tab[], making = false): Tabs => {
  const leaving = now.leaving.filter((sid) => !list.some((t) => t.sid === sid && (t.hidden || !t.alive)));
  // A tab in the background gets no pane; one that has a pane keeps it.
  const here = list.filter(
    (t) => (!t.hidden || has(now.panes, t.sid)) && !leaving.includes(t.sid) && !now.closing.includes(t.sid),
  );
  const kept = now.panes
    .map((p) => {
      const t = here.find((one) => one.sid === p.sid);
      // One that is being closed is in the list until main has closed it, and it changes no more.
      const ends = now.closing.includes(p.sid) && list.some((x) => x.sid === p.sid);
      const same = p.lost ? { ...p, lost: false } : p;
      return { p: ends ? same : relisted(p, t), stays: !!t || !p.connecting || ends || making };
    })
    // A tab that waited for its start comes back with another sid. Any other that left the list stays, with its text.
    .filter(({ stays }) => stays)
    .map(({ p }) => p);
  const panes = [...kept, ...here.filter((t) => !has(now.panes, t.sid)).map(paneOf)];
  // It keeps its place: the page tabs to its right move by it when it goes.
  const listed = list.filter((t) => has(panes, t.sid)).map((t) => t.sid);
  // Those that left the list come after it, in the order they had (project-page.js:2275).
  const left = strip(now).filter((sid) => !listed.includes(sid) && panes.some((p) => p.sid === sid && !p.page));
  const order = [...listed, ...left];
  const background = list
    .filter((t) => t.hidden && t.alive && !has(now.panes, t.sid))
    .map((t) => ({
      sid: t.sid,
      title: t.title || t.sid,
      state: t.state,
      kind: t.kind,
      after: listed.filter((sid) => list.findIndex((x) => x.sid === sid) < list.indexOf(t)).length,
      ...(t.runs ? { runs: t.runs } : {}),
      ...(t.stateAt ? { stateAt: t.stateAt } : {}),
      ...rowFacts(t),
    }));
  const active = has(panes, now.active) ? now.active : '';
  // An agent recognised in a terminal that was shown later than the agent shown last takes its place (project-page.js:2232).
  let { agent } = now;
  for (const { sid, pics } of here)
    if (pics && has(now.panes, sid) && now.recent.lastIndexOf(sid) > now.recent.lastIndexOf(agent)) agent = sid;
  const recent = now.recent.filter((sid) => has(panes, sid));
  return { ...now, panes, order, leaving, background, active, recent, agent };
};

/** The tab on the screen, if its agent finishes with this list (t1470): it is told as looked at once more; '' none. */
export const finished = (now: Tabs, list: readonly Tab[]): string => {
  const p = now.panes.find((x) => x.sid === now.active);
  const t = list.find((x) => x.sid === now.active);
  return p && t && t.state === 'done' && p.state !== 'done' && !now.closing.includes(p.sid) ? p.sid : '';
};

/** A new list with no layout: a tab is always on the screen. */
export const listed = (now: Tabs, list: readonly Tab[], making = false): Tabs => {
  const next = taken(now, list, making);
  if (has(next.panes, now.wanted)) return onScreen({ ...next, wanted: '' }, now.wanted);
  if (next.active) return next;
  // The one that took the place of the shown one, in the strip with its page tabs; else the first terminal, else the first page.
  const keys = strip(next);
  // Its place is counted without the ones before it that are gone too: `sync` takes them out one by one.
  const all = strip(now);
  const before = all.slice(0, Math.max(0, all.indexOf(now.active)));
  const left = now.panes.filter((p) => !before.includes(p.sid) || has(next.panes, p.sid));
  const at = strip({ ...now, panes: left }).indexOf(now.active);
  const first = keys.find((sid) => !isPage(next.panes.find((p) => p.sid === sid))) ?? keys[0] ?? '';
  const sid = at < 0 ? first : keys[Math.min(at, keys.length - 1)];
  return sid ? onScreen(next, sid) : next;
};

/** Whether two lists of the background say the same: the tabs in their order, each with its name, state and kind, and what its row says. */
export const sameBackground = (a: readonly Bg[], b: readonly Bg[]): boolean =>
  a.length === b.length &&
  a.every((x, i) => {
    const y = b[i];
    return (
      !!y &&
      x.sid === y.sid &&
      x.title === y.title &&
      x.state === y.state &&
      x.kind === y.kind &&
      x.after === y.after &&
      x.unseen === y.unseen &&
      x.hushed === y.hushed &&
      x.asks === y.asks &&
      x.perm === y.perm &&
      x.agentName === y.agentName &&
      x.runs === y.runs &&
      x.stateAt === y.stateAt
    );
  });

/** Main asks to show a tab. */
export const shown = (now: Tabs, sid: string): Tabs => {
  const next = { ...now, leaving: without(now.leaving, sid) };
  // One that main asked for before and that has not come yet is still shown when it comes (`wantShow`).
  return has(now.panes, sid) ? onScreen(next, sid) : { ...next, wanted: sid };
};

/** Main refused to attach a tab. */
export const refused = (now: Tabs, sid: string, notice: string): Tabs =>
  changePane(now, sid, (p) => ({ ...p, alive: false, notice }));

/** Words for a tab that lives on; '' forgets the last ones, so that the same ones are written again. */
export const worded = (now: Tabs, sid: string, notice: string): Tabs => changePane(now, sid, (p) => ({ ...p, notice }));

/** The program of a tab ended. `state` says whether with an error; '' keeps the last one (project-page.js:2336). */
export const exited = (now: Tabs, sid: string, notice: string, state: string): Tabs =>
  now.closing.includes(sid)
    ? now
    : changePane(now, sid, (p) => ({ ...p, alive: false, notice, state: state || p.state }));

/** `term:close` is on its way for the tab (project-page.js:1113). */
export const closing = (now: Tabs, sid: string): Tabs =>
  now.closing.includes(sid) ? now : { ...now, closing: [...now.closing, sid] };
/** Main refused to close it: it stays, with the words of main (project-page.js:1115). */
export const kept = (now: Tabs, sid: string, notice: string): Tabs =>
  worded({ ...now, closing: without(now.closing, sid) }, sid, notice);

/** What main took of the fields of a tab, or what the page knows of them before the next list (project-page.js:1087). */
export const updated = (
  now: Tabs,
  sid: string,
  fields: Partial<Pick<Pane, 'title' | 'color' | 'icon' | 'warm' | 'ctxWin' | 'connecting'>>,
): Tabs => (has(now.panes, sid) ? changePane(now, sid, (p) => ({ ...p, ...fields })) : now);

/** The link to the daemon is lost; the terminals may live on, so the next list decides. */
export const lost = (now: Tabs, notice: string): Tabs => ({
  ...now,
  panes: now.panes.map((p) => (p.alive && !p.page ? { ...p, lost: true, notice } : p)),
});

/** A tab is closed (P19, `dropTab`): if it was on the screen, the one open before it takes its place, else the next, else the one before (t76). */
export const closed = (now: Tabs, sid: string): Tabs => {
  if (!has(now.panes, sid)) return now;
  const keys = strip(now);
  const i = keys.indexOf(sid);
  const next: Tabs = {
    ...now,
    // The page tabs after it move one place to the left (`dropTab`).
    panes: now.panes
      .filter((p) => p.sid !== sid)
      .map((p) =>
        p.page && p.page.pos !== PAGE_END && p.page.pos > i ? { ...p, page: { ...p.page, pos: p.page.pos - 1 } } : p,
      ),
    order: without(now.order, sid),
    recent: without(now.recent, sid),
    agent: now.agent === sid ? '' : now.agent,
    walk: null,
  };
  if (now.active !== sid) return next;
  const after = [...next.recent].reverse().find((s) => has(next.panes, s)) || keys[i + 1] || keys[i - 1];
  return after ? onScreen(next, after) : { ...next, active: '' };
};

/** A tab goes to the background (`onHide`): the page drops it as a closed one, and it is not shown again until main has hidden it. */
export const hidden = (now: Tabs, sid: string): Tabs =>
  has(now.panes, sid) ? { ...closed(now, sid), leaving: [...now.leaving, sid] } : now;

/**
 * Ctrl+Tab, or with Shift back (P36, `walkRecent`): a step through the tabs from the recent to the old, then the ones never
 * opened. The first step needs two tabs. The tab on the screen changes, the recent ones do not, until the walk ends.
 */
export const walked = (now: Tabs, dir: 1 | -1): Tabs => {
  let walk = now.walk;
  if (!walk) {
    const list = [...now.recent].reverse().filter((sid) => has(now.panes, sid));
    for (const sid of strip(now)) if (!list.includes(sid)) list.push(sid);
    if (list.length < 2) return now;
    walk = { list, i: Math.max(0, list.indexOf(now.active)), from: now.active };
  }
  const i = (walk.i + dir + walk.list.length) % walk.list.length;
  const sid = walk.list[i] ?? '';
  return { ...now, walk: { ...walk, i }, active: has(now.panes, sid) ? sid : now.active };
};

/** Ctrl is released (`walkCommit`): the chosen tab becomes the recent one. */
export const walkEnded = (now: Tabs): Tabs => (now.walk && now.active ? onScreen(now, now.active) : now);

/** Esc, or the window lost its focus (`walkCancel`): back to the tab the walk began on, if it is still there. */
export const walkCancelled = (now: Tabs): Tabs => {
  if (!now.walk) return now;
  const { from } = now.walk;
  const back: Tabs = { ...now, walk: null };
  const sid = has(now.panes, from) ? from : now.active;
  return has(now.panes, sid) ? onScreen(back, sid) : back;
};

/** The tabs in the order of the steps: the strip; in the new frame the list on the left, "Agents" and then "Pages" (t2108). */
export const stepOrder = (now: Tabs, framed: boolean): readonly string[] => {
  const keys = strip(now);
  if (!framed) return keys;
  const page = (sid: string): boolean => isPage(now.panes.find((p) => p.sid === sid));
  return [...keys.filter((sid) => !page(sid)), ...keys.filter(page)];
};

/** Ctrl+PgDn and Ctrl+PgUp (P36, `stepTab`): the neighbour in that order, wrapping; nothing with fewer than two tabs. */
export const stepped = (now: Tabs, dir: 1 | -1, framed = false): Tabs => {
  const keys = stepOrder(now, framed);
  if (keys.length < 2) return now;
  const i = keys.indexOf(now.active);
  const at = (i < 0 && dir > 0 ? -1 : i < 0 ? 0 : i) + dir;
  return onScreen(now, keys[(at + keys.length) % keys.length] ?? '');
};

/**
 * A tab dropped before the tab at place `at` of the strip, or at its end (P20, `moveTab`). The same place gives back `now`
 * itself: nothing is sent. The panes do not move.
 */
export const moved = (now: Tabs, sid: string, at: number): Tabs => {
  const keys = [...strip(now)];
  const from = keys.indexOf(sid);
  if (from < 0) return now;
  keys.splice(from, 1);
  keys.splice(at > from ? at - 1 : at, 0, sid);
  if (keys.every((k, i) => k === strip(now)[i])) return now;
  // A page tab keeps its new place as `pos`; main's order has the terminals only (the legacy `moveTab`).
  const pos = new Map(keys.map((k, i) => [k, i]));
  return {
    ...now,
    order: keys.filter((k) => !isPage(now.panes.find((p) => p.sid === k))),
    panes: now.panes.map((p) => (p.page ? { ...p, page: { ...p.page, pos: pos.get(p.sid) ?? p.page.pos } } : p)),
  };
};

/**
 * A plugin adds a page tab (`host.pages.addTab`). Its place is the one the plugin gave, else the end of the strip; a tab
 * with this sid is already there: nothing changes.
 */
export const pageAdded = (
  now: Tabs,
  tab: {
    readonly sid: string;
    readonly kind: string;
    readonly title: string;
    readonly color: string;
    readonly icon: string;
    readonly look?: true | undefined;
  },
  pos: number | undefined,
): Tabs => {
  if (has(now.panes, tab.sid)) return now;
  const at =
    pos === Infinity
      ? PAGE_END
      : typeof pos === 'number' && Number.isInteger(pos) && pos >= 0
        ? Math.min(pos, PAGE_END)
        : strip(now).length;
  const { look, ...rest } = tab;
  const pane: Pane = {
    ...rest,
    runs: '',
    bypass: false,
    warm: false,
    warmLast: null,
    ctxWin: '',
    ctxRun: '',
    card: false,
    state: '',
    alive: true,
    connecting: false,
    failed: false,
    notice: '',
    lost: false,
    link: 0,
    page: { pos: at, url: '', busy: false, ...(look && { look }) },
  };
  return { ...now, panes: [...now.panes, pane] };
};

/** The place `pageAdded` gives a tab without one: the end of the strip. */
export const stripLength = (now: Tabs): number => strip(now).length;

/** A plugin changes its page tab (`host.pages.setTab`): the title, the address, the colour, the icon, the sign of work. */
export const pageChanged = (
  now: Tabs,
  sid: string,
  f: {
    readonly title?: string | undefined;
    readonly url?: string | undefined;
    readonly color?: string | undefined;
    readonly icon?: string | undefined;
    readonly busy?: boolean | undefined;
  },
): Tabs =>
  changePane(now, sid, (p) =>
    p.page
      ? {
          ...p,
          ...(f.title && { title: f.title }),
          ...(f.color && { color: f.color }),
          ...(f.icon && { icon: f.icon }),
          page: {
            ...p.page,
            ...(typeof f.url === 'string' && { url: f.url }),
            ...(typeof f.busy === 'boolean' && { busy: f.busy }),
          },
        }
      : p,
  );

/** The order main keeps (`term:reorder`): the tabs of terminals, not the error tabs of the page, whose sid starts with '-'. */
export const reorderOf = (now: Tabs): readonly string[] =>
  now.order.filter((sid) => !sid.startsWith('-') && !isPage(now.panes.find((p) => p.sid === sid)));

/**
 * After a change (P24, the line of `render` and `markSeen`): a tab that came on the screen is told to the daemon as looked
 * at, once per change, and only while the window has the focus. `tell` is the sid to send, '' nothing. The window's focus
 * sends the open tab again by itself, as the legacy focus event does.
 */
export const looked = (now: Tabs, focused: boolean): { readonly tabs: Tabs; readonly tell: string } =>
  now.active === now.seen
    ? { tabs: now, tell: '' }
    : { tabs: { ...now, seen: now.active }, tell: focused ? now.active : '' };
