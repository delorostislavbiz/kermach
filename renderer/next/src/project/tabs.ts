// What the project page has of its tabs (docs/renderer-inventory.md P25, P37, P38), from renderer/project-page.js `sync`
// and `show`: which tabs have a pane, and which one is shown.
// The panes stay in the order they came and are never moved: an xterm is not made again by a new order of the tabs
// (docs/renderer-design.md §5.5). The order of the tabs themselves is that of the list.
import { Schema } from 'effect';
import type { Tab } from '../adapter/terminals.ts';

export const Pane = Schema.Struct({
  sid: Schema.String,
  alive: Schema.Boolean,
  connecting: Schema.Boolean,
  /** Written in the terminal when it changes; '' is nothing. */
  notice: Schema.String,
});
export type Pane = typeof Pane.Type;

export const Tabs = Schema.Struct({
  panes: Schema.Array(Pane),
  /** The sids in the order of the last list. */
  order: Schema.Array(Schema.String),
  /** The tab on the screen, '' none. */
  active: Schema.String,
  /** A tab that main asked to show before the list had it. */
  wanted: Schema.String,
});
export type Tabs = typeof Tabs.Type;
export const NO_TABS: Tabs = { panes: [], order: [], active: '', wanted: '' };

const has = (panes: readonly Pane[], sid: string): boolean => panes.some((p) => p.sid === sid);

/** A new list. */
export const listed = (now: Tabs, list: readonly Tab[]): Tabs => {
  // A tab in the background gets no pane; one that has a pane keeps it.
  const here = list.filter((t) => !t.hidden || has(now.panes, t.sid));
  const kept = now.panes
    // A tab that waited for its start comes back with another sid. Any other that left the list stays, with its text.
    .filter((p) => !p.connecting || has(here, p.sid))
    .map((p) => {
      const t = here.find((one) => one.sid === p.sid);
      if (!t) return p;
      // The end of a program is told by its own event; the list tells only why a tab did not start.
      const notice = !t.alive && t.failed ? t.notice : p.notice;
      return { ...p, connecting: t.connecting, alive: p.alive && t.alive, notice };
    });
  const panes = [
    ...kept,
    ...here
      .filter((t) => !has(now.panes, t.sid))
      .map(({ sid, alive, connecting, notice }) => ({ sid, alive, connecting, notice: alive ? '' : notice })),
  ];
  const order = here.map((t) => t.sid);
  // The one that took the place of the shown one; else the first.
  const instead = order[Math.min(Math.max(0, now.order.indexOf(now.active)), order.length - 1)] ?? '';
  const active = has(panes, now.active) ? now.active : instead;
  return has(panes, now.wanted)
    ? { panes, order, active: now.wanted, wanted: '' }
    : { panes, order, active, wanted: now.wanted };
};

/** Main asks to show a tab. */
export const shown = (now: Tabs, sid: string): Tabs =>
  has(now.panes, sid) ? { ...now, active: sid, wanted: '' } : { ...now, wanted: sid };

/** Main refused to attach a tab. */
export const refused = (now: Tabs, sid: string, notice: string): Tabs => ({
  ...now,
  panes: now.panes.map((p) => (p.sid === sid ? { ...p, alive: false, notice } : p)),
});
