// The list of the tabs on the left (docs/renderer-inventory.md P13, P14, P16, P22, P38), from renderer/project-page.js
// `render`: the group "Agents" with its count and "N waiting", then a row for each tab. A row has the tile tinted by the
// tab's colour, the name with its signs, the state word (with the reason of a tab that did not start), and the cross.
// The parts a row and a tab of the strip share are here too (strip.ts takes them).
// - Every row has `data-sid`: main looks for it before `term:show` (P38, main/project-window.ts:186).
// - A click shows the tab; a click on its cross closes it without showing it (P16, P18). The cross is the innermost
//   element with a handler, so the row does not get its click. A right click opens the menu of the tab (P17).
// - The chosen row is scrolled into view when it or the number of tabs changes, with the head of its group (t2108).
// - The page tabs of the plugins are the group "Pages" after "Agents" (t2108): the row has the class `site` and the address
//   as its second line, not a state; a page where an agent is at work has `busy` (t1961), here and in the strip.
// - The live tabs in the background are the group "In background" last (P23, project-page.js:896-898): a row `bgrow` with the
//   name, the state and "show"; a click on it sends `term:unhide` (:2187-2190). The themes of the frame show it.
// Folding the groups is here (P13, side-prefs.ts); the star of the main tab and the diamond of a companion are `marks` (P30).
import { Effect, Schema, Stream } from 'effect';
import { Component, Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { msg, type Text, type Translator } from '../shared/i18n.ts';
import { DEFAULT_COLOR, iconView, type Own, safeColor } from '../shared/icons.ts';
import { colorOf, type LookValue } from '../shared/look.ts';
import { stateShapes, stateColor, stateWord, type StateName } from '../shared/states.ts';
import { TESTID } from '../shared/testids.ts';
import { sign } from '../shared/sign.ts';
import type { Mate } from './companions.ts';
import { markClasses, type Marks } from './drag.ts';
import { stateOf, tabColor } from './tabrow.ts';
import type { Bg, Pane } from './tabs.ts';

/** What the parts of a tab draw with. */
export type TabLook = {
  readonly tr: Translator;
  readonly look: LookValue;
  readonly own: Own;
  /** The marks of a drag (drag.ts): the tab carried, and where it lands. */
  readonly marks?: Marks;
  /** The main tab and the companions the plugin "Roadmap" told (companions.ts): their signs after the name (P30). */
  readonly mate?: Mate;
  /** The tabs in the parts of the layout, '' an empty part; none without a layout. */
  readonly parts?: readonly string[];
};
/** What a click on a tab says: show it; close it; its menu, at a point of the window (P17). */
export type TabActs<M> = {
  readonly pick: (sid: string) => M;
  readonly close: (sid: string) => M;
  readonly menu: (sid: string, x: number, y: number) => M;
};

/** The colours a tab gets by its kind: a pane of another one has a frame of it (t1053). */
const KIND_COLORS = new Set(['#2091F6', '#ECA855', '#8D91A5', '#20A98C', DEFAULT_COLOR.toUpperCase()]);
/** The colour of the frame of a pane, '' none. */
export const frameColor = (p: Pane): string => {
  const c = safeColor(p.color);
  return KIND_COLORS.has(c.toUpperCase()) ? '' : c;
};
/** The colour a tab is drawn in. */
export const colorOfTab = (p: Pane): string => tabColor({ ...p, color: safeColor(p.color) });

/** The reason a tab did not start; it already begins with the state word, or it gets it (t349). */
const failHint = (tr: Translator, why: string): string => {
  const word = stateWord(tr, 'failed');
  return why.toLowerCase().startsWith(word.toLowerCase()) ? why : `${word}: ${why}`;
};
/** The tooltip of a state: its word, for a tab that did not start its reason too. */
export const stateHint = (tr: Translator, p: Pane, k: StateName): string =>
  k === 'failed' ? failHint(tr, p.why ?? '') : stateWord(tr, k);

/** The drawing of a state (`glyph`). */
export const glyph = <M>(h: Html.H<M>, look: LookValue, k: StateName) =>
  h
    .el('svg')
    .attrs({ class: 'sg', width: '12', height: '12', viewBox: '0 0 12 12' })
    .children(...stateShapes(h, look, k));

/** The header of a terminal in a part of a layout (`.phead`, D-9): the colour dot, the name and "· state" (project-page.js:903). */
export const paneHead = <M>(h: Html.H<M>, tr: Translator, p: Pane) => {
  const k = stateOf(p);
  return h.div
    .class('phead')
    .children(
      h.i.attr('style', `background:${colorOfTab(p)}`),
      h.b.children(p.title),
      ...(k ? [h.span.children('·'), h.span.children(stateWord(tr, k))] : []),
    );
};

/** The classes of the chosen one, of one in view in another part of a layout (t397), of one that needs a reply. */
export const tabClasses = (p: Pane, k: StateName | '', active: string, parts: readonly string[] = []) => [
  p.sid === active ? 'on' : parts.includes(p.sid) && 'vis',
  k === 'waiting' && 'need',
  p.page?.busy && 'busy',
];

/** Why a warm-up was skipped (t2046), by the daemon's code (daemon/next/core/warm.ts `mayWarm`). */
const WARM_WHY: Readonly<Record<string, Text>> = {
  draft: msg('page.warmWhyDraft', 'there is typed text in the input field'),
  history: msg('page.warmWhyHistory', 'the input field holds a previous command (up arrow)'),
  search: msg('page.warmWhySearch', 'history search is open (Ctrl+R)'),
  menu: msg('page.warmWhyMenu', 'a Claude picker, question or command window is open'),
  none: msg(
    'page.warmWhyNone',
    'the app does not see the Claude input field: Claude is closed, or its new version draws the field differently',
  ),
  tasks: msg('page.warmWhyTasks', 'background tasks are running on screen'),
  limit: msg('page.warmWhyLimit', 'a subscription limit line is on screen'),
  answer: msg('page.warmWhyAnswer', 'Claude is still answering'),
  ask: msg('page.warmWhyAsk', 'Claude is waiting for an answer to a question'),
  over: msg('page.warmWhyOver', 'there was no work for a long time, so warm-up stopped until your next message'),
};
const two = (n: number): string => String(n).padStart(2, '0');

/** The cache warm-up sign (t1795) with the outcome of the last warm-up (t2046): grey with "!" and the reason when skipped. */
const warmMark = <M>(h: Html.H<M>, { t, say }: Translator, p: Pane) => {
  const last = p.warmLast;
  if (last && last.how === 'skip') {
    const w = WARM_WHY[last.why];
    const why = w ? say(w) : last.why;
    const tip = `${t('page.warmSkipHint', 'Cache warm-up skipped, the conversation cache may go cold. Reason')}: ${why}`;
    return h.span
      .class('warm', 'skip')
      .attrs({ 'data-why': last.why, title: tip, style: 'margin-left:4px;color:#8E8E8E' })
      .children(
        '♨',
        h.span.attr('style', 'color:#E0A040;font-weight:700;font-size:10px;margin-left:1px').children('!'),
      );
  }
  let tip = t('page.warmOnHint', 'Cache warm-up is on: the tab does not sleep and the conversation cache stays warm');
  if (last && last.how === 'sent' && last.at) {
    const d = new Date(last.at);
    tip += `. ${t('page.warmSentAt', 'Last warm-up sent at')} ${two(d.getHours())}:${two(d.getMinutes())}`;
  }
  return h.span
    .class('warm')
    .attrs({ 'data-why': '', title: tip, style: 'margin-left:4px;color:#E07A3C' })
    .children('♨');
};

/** The star of the main tab (t1485), the diamond of a companion (t1486) and its "nobody to tell" (t1514). */
const mateMarks = <M>(h: Html.H<M>, { t }: Translator, mate: Mate, sid: string) => [
  ...(sid === mate.main
    ? [
        h.span
          .class('mainmark')
          .attrs({ title: t('page.mainTab', 'Main: card messages go here'), style: 'margin-left:4px;color:#ECA855' })
          .children('★'),
      ]
    : []),
  ...(mate.comps.some((c) => c.sid === sid)
    ? [
        h.span
          .class('compmark')
          .attrs({
            title: `${t('page.companionTab', 'Companion session')}: ${mate.comps.find((c) => c.sid === sid)?.topic ?? ''}`,
            style: 'margin-left:4px;color:#9B7BEA',
          })
          .children('◇'),
      ]
    : []),
  ...(mate.held.includes(sid)
    ? [
        h.span
          .class('compheld')
          .attrs({
            title: t(
              'page.companionHeld',
              'Nobody to tell: the main session did not get the line of this session. It goes to the new main session when one is marked',
            ),
            style: 'margin-left:3px;color:#E0A040',
          })
          .children('⚠'),
      ]
    : []),
];

/** The signs after the name: the lightning of Claude without permission questions (t851), the warm-up (t1795). */
export const marks = <M>(h: Html.H<M>, { tr, own, mate }: TabLook, p: Pane) => [
  ...(p.bypass
    ? [
        h.span
          .class('by')
          .attrs({
            title: tr.t('page.claudeBypass', 'Claude without permission prompts'),
            style: 'display:inline-flex;vertical-align:-2px;margin-left:4px',
          })
          .children(iconView(h, own, 'bolt', { color: '#ECA855', size: 12 })),
      ]
    : []),
  ...(p.warm ? [warmMark(h, tr, p)] : []),
  ...(mate ? mateMarks(h, tr, mate, p.sid) : []),
];

/** The cross that closes a tab without showing it (t171). */
export const closeX = <M>(h: Html.H<M>, { tr, look, own }: TabLook, p: Pane, acts: TabActs<M>) =>
  h.span
    .class('x')
    .attrs({ 'data-close': '', title: tr.t('common.close', 'Close'), 'data-testid': TESTID.projectTabClose })
    .on('click', () => acts.close(p.sid))
    .children(iconView(h, own, 'close', { color: colorOf(look, 'muted') || '#8D91A5', size: 12, width: 2 }));

/** The second line of a row: "connecting…", the state with its drawing, or nothing (the line keeps the height). */
const stateLine = <M>(h: Html.H<M>, { tr, look }: TabLook, p: Pane, k: StateName | '') => {
  if (p.connecting) return h.div.class('st').children(tr.t('page.podklyuchaetsya', 'connecting…'));
  if (!k) return h.div.class('st');
  return h.div
    .class('st')
    .attrs({
      'data-state': k,
      style: `color:${stateColor(look, k)}`,
      ...(k === 'failed' && { title: stateHint(tr, p, k) }),
    })
    .children(glyph(h, look, k), stateWord(tr, k));
};

/** A row of the list. */
const row = <M>(h: Html.H<M>, look: TabLook, p: Pane, active: string, acts: TabActs<M>) => {
  const k = stateOf(p);
  const c = colorOfTab(p);
  const url = p.page?.url ?? '';
  return h.div
    .key(p.sid)
    .class('term', p.page && 'site', ...tabClasses(p, k, active, look.parts), ...markClasses(look.marks, p.sid))
    .attrs({ 'data-sid': p.sid, 'data-g': p.page ? 'pages' : 'agents', 'data-testid': TESTID.projectRow })
    .on('click', () => acts.pick(p.sid))
    .on('contextmenu', ({ x, y }) => acts.menu(p.sid, x, y), { preventDefault: 'always' })
    .children(
      h.div
        .class('tile')
        .children(
          h.div.class('strip').attr('style', `background:${c}`),
          iconView(h, look.own, p.icon, { color: c, size: 18 }),
        ),
      h.div.class('text').children(
        h.div.class('n').children(p.title, ...marks(h, look, p)),
        p.page
          ? h.div
              .class('st', 'url')
              .attr('title', url)
              .children(url.replace(/^https?:\/\//i, ''))
          : stateLine(h, look, p, k),
      ),
      closeX(h, look, p, acts),
    );
};

/** The head of a group: its name, the count, and how many wait for a reply. */
const group = <M>(
  h: Html.H<M>,
  { t }: Translator,
  g: string,
  name: string,
  n: number | null,
  wait: number,
  off: boolean,
  fold: () => M,
) =>
  h.div
    .key(`grp ${g}`)
    .class('grp', off && 'off')
    .attr('data-grp', g)
    .on('click', fold)
    .children(
      h.span.class('ch').children(sign(h, off ? 'chevR' : 'chevD', 8)),
      name,
      h.span.class('k').children(`${n ?? ''}${wait ? ` · ${t('page.grpWait', '{n} waiting', { n: wait })}` : ''}`),
    );

/** The place of `el` in `box` across (the strip) or down (the list); the first row of a group keeps its head in view. */
export const revealIn = (box: HTMLElement, el: HTMLElement, across: boolean): void => {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const before = el.previousElementSibling;
  const head = !across && before && before.classList.contains('grp') ? before.getBoundingClientRect() : null;
  const lo = across ? r.left - b.left : (head ? head.top - 6 : r.top) - b.top;
  const hi = across ? r.right - b.right : r.bottom - b.bottom;
  if (lo < 0) box[across ? 'scrollLeft' : 'scrollTop'] += lo;
  else if (hi > 0) box[across ? 'scrollLeft' : 'scrollTop'] += Math.min(hi, lo);
};
/**
 * The chosen one into view, at once: a mount hears its args after the host has committed the redraw, so the chosen tab is
 * there. As the legacy `revealActive` inside `render`: a reveal a frame later would undo a wheel that came in between.
 */
export const reveal = (box: HTMLElement, across: boolean): void => {
  const el = box.querySelector<HTMLElement>('.on[data-sid]');
  if (el) revealIn(box, el, across);
};

/** The list brings its chosen row into view when it or the number of tabs changes, not on other redraws. */
export const ListReveal = Mount.make(
  'ListReveal',
  { args: { key: Schema.String } },
  (box: HTMLElement, first, changes) =>
    Effect.gen(function* () {
      let key = first.key;
      reveal(box, false);
      yield* changes.pipe(
        Stream.runForEach((next) =>
          Effect.sync(() => {
            if (next.key === key) return;
            key = next.key;
            reveal(box, false);
          }),
        ),
      );
      return Component.noop;
    }),
);

export type TabListProps<M> = TabLook & {
  readonly panes: readonly Pane[];
  /** Main has told the tabs: until then no count is drawn, a "0" would say that there are none (D-065). */
  readonly listed: boolean;
  readonly active: string;
  readonly acts: TabActs<M>;
  /** The groups folded (P13), and a click on the head of one. */
  readonly folded: Readonly<Record<string, boolean>>;
  readonly fold: (g: string) => M;
  /** The live tabs in the background, and a click on the row of one (P23). */
  readonly bg?: readonly Bg[];
  readonly unhide?: (sid: string) => M;
};

/** The states a row of "In background" draws (project-page.js:897). */
const BG_STATES = new Set<string>(['waiting', 'error', 'working', 'done']);

/** A row of the group "In background". */
const bgRow = <M>(h: Html.H<M>, { tr, look }: TabLook, x: Bg, unhide: ((sid: string) => M) | undefined) => {
  const k = BG_STATES.has(x.state) ? (x.state as StateName) : '';
  const row = h.div
    .key(`bg ${x.sid}`)
    .class('term', 'bgrow', k === 'waiting' && 'need')
    .attrs({ 'data-bgsid': x.sid, 'data-g': 'bg' })
    .children(
      h.div.class('text').children(
        h.div.class('n').children(x.title),
        k
          ? h.div
              .class('st')
              .attr('style', `color:${stateColor(look, k)}`)
              .children(glyph(h, look, k), stateWord(tr, k))
          : h.div.class('st'),
      ),
      h.span.class('show').attr('data-bgsid', x.sid).children(tr.t('page.bgShow', 'show')),
    );
  return unhide ? row.on('click', unhide(x.sid)) : row;
};

/** #list: the group "Agents" and its rows, in the order of the tabs, then the group "Pages" when there are pages. */
export const tabList = <M>(
  h: Html.H<M>,
  { panes, listed, active, acts, folded, fold, bg = [], unhide, ...look }: TabListProps<M>,
) => {
  const agents = panes.filter((p) => !p.page);
  const pages = panes.filter((p) => p.page);
  const wait = agents.filter((p) => stateOf(p) === 'waiting').length;
  return h.div
    .id('list')
    .class(...['agents', 'pages', 'bg'].map((g) => folded[g] && `g-${g}`))
    .onMount(ListReveal({ key: `${active}|${panes.length}` }))
    .children(
      group(
        h,
        look.tr,
        'agents',
        look.tr.t('page.agenty', 'Agents'),
        listed || agents.length ? agents.length : null,
        wait,
        folded['agents'] === true,
        () => fold('agents'),
      ),
      ...agents.map((p) => row(h, look, p, active, acts)),
      ...(pages.length
        ? [
            group(
              h,
              look.tr,
              'pages',
              look.tr.t('page.grpPages', 'Pages'),
              pages.length,
              0,
              folded['pages'] === true,
              () => fold('pages'),
            ),
            ...pages.map((p) => row(h, look, p, active, acts)),
          ]
        : []),
      ...(bg.length
        ? [
            group(
              h,
              look.tr,
              'bg',
              look.tr.t('page.grpBg', 'In background'),
              bg.length,
              bg.filter((x) => x.state === 'waiting').length,
              folded['bg'] === true,
              () => fold('bg'),
            ),
            ...bg.map((x) => bgRow(h, look, x, unhide)),
          ]
        : []),
    );
};

/** The number of the terminals in the head of the list (t1708): the ones that live, not the pages. */
export const liveCount = (panes: readonly Pane[], listed: boolean): string =>
  listed || panes.length ? String(panes.filter((p) => p.alive && !p.page).length) : '';
