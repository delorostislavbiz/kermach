// What the project page has of its tabs (docs/renderer-inventory.md P22, P23, P25, P37, P38), from renderer/project-page.js
// `sync`, `show`, `dropTab` and the events of a tab: which tabs have a pane, which one is shown, and what is written in them.
// The panes stay in the order they came and are never moved: an xterm is not made again by a new order of the tabs
// (docs/renderer-design.md §5.5). The order of the tabs themselves is that of the list.
import { Schema } from 'effect';
import type { Tab } from '../adapter/terminals.ts';

export const Pane = Schema.Struct({
  sid: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  state: Schema.String,
  alive: Schema.Boolean,
  connecting: Schema.Boolean,
  /** Written in the terminal when it changes; '' is nothing. */
  notice: Schema.String,
  /** The link to the daemon broke while the tab was attached. */
  lost: Schema.Boolean,
  /** How many times the link came back for it: with each the tab is attached again. */
  link: Schema.Finite,
});
export type Pane = typeof Pane.Type;

export const Tabs = Schema.Struct({
  panes: Schema.Array(Pane),
  /** The sids in the order of the last list. */
  order: Schema.Array(Schema.String),
  /** The tab on the screen, '' none. */
  active: Schema.String,
  /** The tabs that were on the screen, the last one at the end. */
  recent: Schema.Array(Schema.String),
  /** A tab that main asked to show before the list had it. */
  wanted: Schema.String,
  /** Tabs gone to the background that a list on its way may still have as shown. */
  leaving: Schema.Array(Schema.String),
  /** The live tabs in the background. */
  background: Schema.Array(Schema.String),
});
export type Tabs = typeof Tabs.Type;
export const NO_TABS: Tabs = { panes: [], order: [], active: '', recent: [], wanted: '', leaving: [], background: [] };

const has = (panes: readonly Pane[], sid: string): boolean => panes.some((p) => p.sid === sid);
const without = (sids: readonly string[], sid: string): readonly string[] => sids.filter((s) => s !== sid);
/** `sid` is on the screen, '' none. */
const onScreen = (now: Tabs, sid: string): Tabs => ({
  ...now,
  active: sid,
  recent: sid ? [...without(now.recent, sid), sid] : now.recent,
});
const changePane = (now: Tabs, sid: string, change: (p: Pane) => Pane): Tabs => ({
  ...now,
  panes: now.panes.map((p) => (p.sid === sid ? change(p) : p)),
});

/** A pane after a new list in which its tab is `tab`. */
const relisted = (p: Pane, tab: Tab | undefined): Pane => {
  // The daemon does not have it any more: after a lost link this is how its end is told.
  if (!tab) return p.lost ? { ...p, lost: false, alive: false } : p;
  const { title, state, connecting } = tab;
  // The words on the lost link are forgotten, so that a second loss writes them again.
  if (p.lost && tab.alive)
    return { ...p, title, state, connecting, alive: true, lost: false, link: p.link + 1, notice: '' };
  // The end of a program is told by its own event; the list tells only why a tab did not start.
  const notice = !tab.alive && tab.failed ? tab.notice : p.notice;
  return { ...p, title, state, connecting, alive: p.alive && tab.alive, lost: false, notice };
};
const paneOf = ({ sid, kind, title, state, alive, connecting, notice }: Tab): Pane => ({
  sid,
  kind,
  title,
  state,
  alive,
  connecting,
  notice: alive ? '' : notice,
  lost: false,
  link: 0,
});

/** A new list. It came, so the link is there. */
export const listed = (now: Tabs, list: readonly Tab[]): Tabs => {
  const leaving = now.leaving.filter((sid) => !list.some((t) => t.sid === sid && (t.hidden || !t.alive)));
  // A tab in the background gets no pane; one that has a pane keeps it.
  const here = list.filter((t) => (!t.hidden || has(now.panes, t.sid)) && !leaving.includes(t.sid));
  const kept = now.panes
    .map((p) => {
      const t = here.find((one) => one.sid === p.sid);
      return { p: relisted(p, t), stays: !!t || !p.connecting };
    })
    // A tab that waited for its start comes back with another sid. Any other that left the list stays, with its text.
    .filter(({ stays }) => stays)
    .map(({ p }) => p);
  const panes = [...kept, ...here.filter((t) => !has(now.panes, t.sid)).map(paneOf)];
  const order = here.map((t) => t.sid);
  const background = list.filter((t) => t.hidden && t.alive && !has(now.panes, t.sid)).map((t) => t.sid);
  const next: Tabs = { ...now, panes, order, leaving, background, recent: now.recent.filter((sid) => has(panes, sid)) };
  if (has(panes, now.wanted)) return onScreen({ ...next, wanted: '' }, now.wanted);
  if (has(panes, now.active)) return next;
  // The one that took the place of the shown one; else the first.
  return onScreen(next, order[Math.min(Math.max(0, now.order.indexOf(now.active)), order.length - 1)] ?? '');
};

/** Main asks to show a tab. */
export const shown = (now: Tabs, sid: string): Tabs => {
  const next = { ...now, leaving: without(now.leaving, sid) };
  return has(now.panes, sid) ? onScreen({ ...next, wanted: '' }, sid) : { ...next, wanted: sid };
};

/** A tab goes to the background. The one that was open before it is shown, else its neighbour. */
export const hidden = (now: Tabs, sid: string): Tabs => {
  if (!has(now.panes, sid)) return now;
  const next: Tabs = {
    ...now,
    panes: now.panes.filter((p) => p.sid !== sid),
    order: without(now.order, sid),
    recent: without(now.recent, sid),
    leaving: [...now.leaving, sid],
  };
  if (now.active !== sid) return next;
  const at = now.order.indexOf(sid);
  return onScreen(next, next.recent.at(-1) ?? now.order[at + 1] ?? now.order[at - 1] ?? next.panes[0]?.sid ?? '');
};

/** Main refused to attach a tab. */
export const refused = (now: Tabs, sid: string, notice: string): Tabs =>
  changePane(now, sid, (p) => ({ ...p, alive: false, notice }));

/** Words for a tab that lives on; '' forgets the last ones, so that the same ones are written again. */
export const worded = (now: Tabs, sid: string, notice: string): Tabs => changePane(now, sid, (p) => ({ ...p, notice }));

/** The program of a tab ended. `state` says whether with an error. */
export const exited = (now: Tabs, sid: string, notice: string, state: string): Tabs =>
  changePane(now, sid, (p) => ({ ...p, alive: false, notice, state }));

/** The link to the daemon is lost; the terminals may live on, so the next list decides. */
export const lost = (now: Tabs, notice: string): Tabs => ({
  ...now,
  panes: now.panes.map((p) => (p.alive ? { ...p, lost: true, notice } : p)),
});
