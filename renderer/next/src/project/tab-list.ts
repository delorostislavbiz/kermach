// The list of the tabs on the left (plan 1.5.0 §4.3, docs/design/README.md; docs/renderer-inventory.md P13, P14, P16, P22, P38):
// the groups "Needs you", "Working", "Quiet", then "Pages" and "In background"; an empty one is not drawn. A row has the sign of
// the state, the name with its marks, the state in words, and at the right the name of the agent with the tab's own colour and icon.
// The parts a row and a tab of the strip share are here too (strip.ts takes them).
// - What a row says and in which group it belongs is tab-words.ts; that no row jumps under the hand, tab-places.ts (`ListRows`).
// - Every row has `data-sid`: main looks for it before `term:show` (P38, main/project-window.ts). A row of a tab in the
//   background has `data-bgsid`: it has no pane to show, a click on it sends `term:unhide` (P23).
// - A click shows the tab; a click on its cross closes it without showing it (P16, P18). The cross is the innermost
//   element with a handler, so the row does not get its click. A right click opens the menu of the tab (P17).
// - A page where an agent is at work says so in the place of the agent's name (t1961).
// - The keyboard: one row is the Tab stop (`ListStop`), the arrows, Home and End move it. Enter does what a click does, the Menu
//   key and Shift+F10 open the menu at the row, Esc goes back to the terminal. F2 is a key of the window (keys.ts).
// Folding the groups is here (P13, side-prefs.ts); the star of the main tab and the diamond of a companion are `marks` (P30).
import { Mount } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { msg, type Text, type Translator } from '../shared/i18n.ts';
import { DEFAULT_COLOR, iconView, lucide, type Own, safeColor } from '../shared/icons.ts';
import { colorOf, type LookValue } from '../shared/look.ts';
import { connectingSign, stateSign, stateColor, stateWord, type StateName } from '../shared/states.ts';
import { TESTID } from '../shared/testids.ts';
import { sign } from '../shared/sign.ts';
import type { Mate } from './companions.ts';
import { markClasses, type Marks } from './drag.ts';
import { stateOf, tabColor } from './tabrow.ts';
import { factOf, type GroupName, inGroups, ListRows, type Rows } from './tab-places.ts';
import type { Bg, Pane } from './tabs.ts';
import { agentOf, isBold, type RowWords, rowWords } from './tab-words.ts';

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
export const glyph = <M>(h: Html.H<M>, look: LookValue, k: StateName) => stateSign(h, look, k, 12);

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

/** A mark after the name: quiet, or amber when it warns; the words are its hint. */
const mark = <M>(h: Html.H<M>, name: Parameters<typeof lucide>[1], cls: string, title: string, warns = false) =>
  h.span
    .class('mk', cls, warns && 'warns')
    .attrs({ title })
    .children(lucide(h, name));

/** The cache warm-up sign (t1795) with the outcome of the last warm-up (t2046): with "!" and the reason when skipped. */
const warmMark = <M>(h: Html.H<M>, { t, say }: Translator, p: Pane) => {
  const last = p.warmLast;
  if (last && last.how === 'skip') {
    const w = WARM_WHY[last.why];
    const why = w ? say(w) : last.why;
    const tip = `${t('page.warmSkipHint', 'Cache warm-up skipped, the conversation cache may go cold. Reason')}: ${why}`;
    return h.span
      .class('mk', 'warm', 'skip')
      .attrs({ 'data-why': last.why, title: tip })
      .children(lucide(h, 'flame'), h.b.children('!'));
  }
  let tip = t('page.warmOnHint', 'Cache warm-up is on: the tab does not sleep and the conversation cache stays warm');
  if (last && last.how === 'sent' && last.at) {
    const d = new Date(last.at);
    tip += `. ${t('page.warmSentAt', 'Last warm-up sent at')} ${two(d.getHours())}:${two(d.getMinutes())}`;
  }
  return mark(h, 'flame', 'warm', tip).attr('data-why', '');
};

/** The star of the main tab (t1485), the diamond of a companion (t1486) and its "nobody to tell" (t1514). */
const mateMarks = <M>(h: Html.H<M>, { t }: Translator, mate: Mate, sid: string) => {
  const comp = mate.comps.find((c) => c.sid === sid);
  return [
    ...(sid === mate.main ? [mark(h, 'star', 'mainmark', t('page.mainTab', 'Main: card messages go here'))] : []),
    ...(comp ? [mark(h, 'diamond', 'compmark', `${t('page.companionTab', 'Companion session')}: ${comp.topic}`)] : []),
    ...(mate.held.includes(sid)
      ? [
          mark(
            h,
            'triangle-alert',
            'compheld',
            t(
              'page.companionHeld',
              'Nobody to tell: the main session did not get the line of this session. It goes to the new main session when one is marked',
            ),
            true,
          ),
        ]
      : []),
  ];
};

/** The marks after the name: Claude without permission questions (t851), the warm-up (t1795), the main tab and companions. */
export const marks = <M>(h: Html.H<M>, { tr, mate }: TabLook, p: Pane) => [
  ...(p.bypass
    ? [mark(h, 'shield-off', 'by', tr.t('page.claudeBypass', 'Claude without permission prompts'), true)]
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

/** The states whose words stand out; in Light they take the colour of the text, the sheet does it by `data-tone`. */
const LOUD = new Set<string>(['waiting', 'error', 'failed', 'lost', 'working']);

/** The sign of a row; a plain terminal, and a page, have the one of their kind. */
const signOf = <M>(h: Html.H<M>, look: LookValue, sign: RowWords['sign']) =>
  sign === ''
    ? lucide(h, 'terminal', 'sg')
    : sign === 'connecting'
      ? connectingSign(h, look)
      : stateSign(h, look, sign);

/** The words under the name. */
const wordsOf = <M>(h: Html.H<M>, look: LookValue, { sign, words }: RowWords) => {
  const line = h.div.class('st');
  if (!sign) return line;
  return line
    .attrs({
      'data-state': sign,
      ...(LOUD.has(sign) && { 'data-tone': 'loud' }),
      style: `--c:${stateColor(look, sign === 'connecting' ? 'done' : sign)}`,
    })
    .children(words);
};

/** The colour and the icon a document gets by itself (plugins/markdown); it is the one page whose look the person changes (P17). */
const DOC = { color: '#E0A458', icon: 'file' };
/** Whether the tab has a colour or an icon of its own: the small tile says it. */
const ownLook = (p: Pane): boolean =>
  p.page ? !!p.page.look && (safeColor(p.color).toUpperCase() !== DOC.color || p.icon !== DOC.icon) : !!p.ownLook;
const ownTile = <M>(h: Html.H<M>, own: Own, p: Pane) => {
  const c = colorOfTab(p);
  return h.span
    .class('own')
    .attr('style', `--p:${c}`)
    .children(iconView(h, own, p.icon, { color: c, size: 12, width: 2 }));
};

/** The sign of a page: the globe of a site, the sheet of a document, else the icon its plugin gave it. */
const pageSign = <M>(h: Html.H<M>, own: Own, p: Pane) =>
  p.page?.look || p.icon === 'file'
    ? lucide(h, 'file-text', 'sg')
    : p.icon === 'globe'
      ? lucide(h, 'globe', 'sg')
      : iconView(h, own, p.icon, { size: 20, width: 2 });

/** The right end of a row: the own tile and the name of the agent. A page says that an agent is at work in it. */
const who = <M>(h: Html.H<M>, look: TabLook, p: Pane) => {
  const name = p.page ? '' : agentOf(p);
  const busy = p.page?.busy
    ? [stateSign(h, look.look, 'working'), look.tr.t('page.rowAgent', 'agent')]
    : name
      ? [name]
      : [];
  return h.span.class('who').children(...(ownLook(p) ? [ownTile(h, look.own, p)] : []), ...busy);
};

/** The row Tab goes to: the keys give it the focus, and the menu opens at it. */
export const ListStop = Html.ref('ProjectListStop', 'div');
/** What a key on a row says: go to another row; open its menu; go back to the terminal. */
export type RowKeys<M> = {
  readonly stop: string;
  readonly walk: (from: string, key: string) => M;
  readonly menu: (sid: string) => M;
  readonly leave: M;
};
/** `press`: what Enter does, as a click on the row; null when there is nothing to do. */
const byKeys = <M>(
  line: ReturnType<Html.H<M>['div']['key']>,
  sid: string,
  on: boolean,
  keys: RowKeys<M>,
  press: M | null,
) => {
  const stop = sid === keys.stop;
  const row = line.attrs({ role: 'option', 'aria-selected': `${on}`, tabindex: stop ? '0' : '-1' }).on(
    'keydown',
    (e) => {
      if (e.alt || e.ctrl || e.meta) return undefined;
      if (e.key === 'Enter' || e.key === ' ') return press ?? undefined;
      if (e.key === 'ContextMenu' || (e.shift && e.key === 'F10')) return keys.menu(sid);
      if (e.key === 'Escape') return keys.leave;
      return ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) ? keys.walk(sid, e.key) : undefined;
    },
    { preventDefault: true },
  );
  return stop ? row.ref(ListStop) : row;
};

/** A row of the list. `g`: the group it stands in. */
const row = <M>(h: Html.H<M>, look: TabLook, p: Pane, g: string, now: number, active: string, acts: TabActs<M>) => {
  const says = rowWords(look.tr, p, now);
  const url = p.page?.url ?? '';
  return h.div
    .key(p.sid)
    .class(
      'term',
      p.page && 'site',
      p.sid === active ? 'on' : look.parts?.includes(p.sid) && 'vis',
      p.page?.busy && 'busy',
      !p.page && isBold(p) && 'bold',
      ...markClasses(look.marks, p.sid),
    )
    .attrs({ 'data-sid': p.sid, 'data-g': g, 'data-testid': TESTID.projectRow })
    .on('click', () => acts.pick(p.sid))
    .on('contextmenu', ({ x, y }) => acts.menu(p.sid, x, y), { preventDefault: 'always' })
    .children(
      h.span.class('sign').children(p.page ? pageSign(h, look.own, p) : signOf(h, look.look, says.sign)),
      h.div.class('n').children(h.span.class('name').attr('title', p.title).children(p.title), ...marks(h, look, p)),
      who(h, look, p),
      p.page
        ? h.div
            .class('st', 'url')
            .attr('title', url)
            .children(url.replace(/^https?:\/\//i, ''))
        : wordsOf(h, look.look, says),
      closeX(h, look, p, acts),
    );
};

/** The row of a tab in the background: in "Needs you" it says where it is; a click brings the tab back. */
const bgRow = <M>(
  h: Html.H<M>,
  { tr, look, mate }: TabLook,
  x: Bg,
  g: string,
  now: number,
  unhide: ((sid: string) => M) | undefined,
) => {
  const says = rowWords(tr, x, now, true);
  const line = h.div
    .key(`bg ${x.sid}`)
    .class('term', 'bgrow', isBold(x) && 'bold')
    .attrs({ 'data-bgsid': x.sid, 'data-g': g })
    .children(
      h.span.class('sign').children(signOf(h, look, says.sign)),
      h.div
        .class('n')
        .children(
          h.span.class('name').attr('title', x.title).children(x.title),
          ...(mate ? mateMarks(h, tr, mate, x.sid) : []),
        ),
      h.span.class('who').children(agentOf(x)),
      wordsOf(h, look, says),
    );
  return unhide ? line.on('click', unhide(x.sid)) : line;
};

/** The head of a group: its name and the count; a press folds it. "Needs you" cannot be folded. */
const group = <M>(
  h: Html.H<M>,
  { t }: Translator,
  g: string,
  name: string,
  n: number,
  off: boolean,
  fold: M | null,
) => {
  const head = h.div
    .key(`grp ${g}`)
    .class('grp', off && 'off')
    .attr('data-grp', g);
  const words = h.span.class('k').children(t('page.grpHead', '{name}, {n}', { name, n }));
  return fold !== null
    ? head.on('click', fold).children(words, h.span.class('ch').children(sign(h, off ? 'chevR' : 'chevD', 12)))
    : head.children(words);
};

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
  /** Where the rows stand and what time it is, and how the list tells it (tab-places.ts). */
  readonly rows: Rows;
  readonly told: (rows: Rows) => M;
  readonly keys: RowKeys<M>;
};

/** The groups that fold. */
const FOLDS = ['work', 'quiet', 'pages', 'bg'];

/** #list: the rows in their groups; inside a group they have the order of the tabs. */
export const tabList = <M>(
  h: Html.H<M>,
  { panes, active, acts, folded, fold, bg = [], unhide, rows, told, keys, ...look }: TabListProps<M>,
) => {
  const { t } = look.tr;
  const names: Readonly<Record<GroupName, string>> = {
    you: t('page.grpNeed', 'Needs you'),
    work: t('page.grpWork', 'Working'),
    quiet: t('page.grpQuiet', 'Quiet'),
    pages: t('page.grpPages', 'Pages'),
    bg: t('page.grpBg', 'In background'),
  };
  return h.div
    .id('list')
    .class(...FOLDS.map((g) => folded[g] && `g-${g}`))
    .attrs({ role: 'listbox', 'aria-label': t('page.vkladki', 'Tabs') })
    .onMount(
      ListRows({
        key: `${active}|${panes.length}`,
        open: active,
        tabs: [...panes.filter((p) => !p.page), ...bg].map(factOf),
      }).pipe(Mount.map(told)),
    )
    .children(
      ...inGroups(panes, bg, rows).flatMap(({ g, rows: items }) => [
        group(h, look.tr, g, names[g], items.length, g !== 'you' && folded[g] === true, g === 'you' ? null : fold(g)),
        ...items.map((r) =>
          'pane' in r
            ? byKeys(
                row(h, look, r.pane, g, rows.now, active, acts),
                r.pane.sid,
                r.pane.sid === active,
                keys,
                acts.pick(r.pane.sid),
              )
            : byKeys(
                bgRow(h, look, r.back, g, rows.now, unhide),
                r.back.sid,
                false,
                keys,
                unhide ? unhide(r.back.sid) : null,
              ),
        ),
      ]),
    );
};

/** The number of the terminals in the head of the list (t1708): the ones that live, not the pages. */
export const liveCount = (panes: readonly Pane[], listed: boolean): string =>
  listed || panes.length ? String(panes.filter((p) => p.alive && !p.page).length) : '';
