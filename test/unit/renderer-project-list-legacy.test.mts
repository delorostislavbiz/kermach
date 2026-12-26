// What a new list does to the tabs and the layout, against the legacy page (docs/renderer-inventory.md P19, P34, P35;
// docs/answers-05-s8.md §4.1). `sync` of renderer/project-page.js is cut out whole, as text, with the functions it calls —
// `show`, `place`, `focusPart`, `keyOf`, `findKey`, `restoreStep`, `setLayout`, `dropTab`, the walk — and runs on the same
// steps as the new page: with a layout and without one, with page tabs in the strip, with tabs that the daemon starts again
// under another sid, with tabs that go to the background, in the themes with the new frame and in the others, and with a
// clock. After every step the strip, the tab on the screen, the recent tabs, the walk, the parts, the keys that wait and
// what the file is given are equal, and so are the tab that gets the screenshot (B5), but for D-060, and the tabs the
// daemon is told about as looked at (P24) and the order it is given (P20).
// The other comparisons hold each function alone: renderer-project-tabs-legacy.test.mts and renderer-project-layout.test.mts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { Tab } from '../../renderer/next/src/adapter/terminals.ts';
import { agentTargetOf } from '../../renderer/next/src/plugins/browser-host.ts';
import { created, pluginOpened } from '../../renderer/next/src/project/create.ts';
import { changed, dataOf, dropped, focused } from '../../renderer/next/src/project/layout.ts';
import {
  type LayoutModel,
  leftIn,
  listedIn,
  merged,
  readLayout,
  settled,
  stateOf,
  steppedIn,
  stripOf,
  walkCancelledIn,
  walkedIn,
  walkEndedIn,
} from '../../renderer/next/src/project/layout-view.ts';
import {
  closed,
  closing,
  exited,
  finished,
  hidden,
  inStrip,
  looked,
  moved,
  NO_TABS,
  pageAdded,
  pageChanged,
  reorderOf,
  shown,
  strip,
  type Tabs,
} from '../../renderer/next/src/project/tabs.ts';
import { recordedRuns } from './legacy-record.mts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const SRC = read('renderer/project-page.js');

/** The text of renderer/project-page.js from `from` up to (not with) `to`, the first one after it. */
function cut(from: string, to: string): string {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`${from} ... ${to} is not where it was in renderer/project-page.js`);
  return SRC.slice(a, b);
}

/** The comment after `ordered`. */
const AFTER_ORDERED = SRC.slice(
  SRC.lastIndexOf('/**', SRC.indexOf('function size() {')),
  SRC.indexOf('function size() {'),
);

/** A terminal as main lists it. */
type Row = {
  readonly sid: string;
  readonly kind: string;
  readonly connecting?: boolean;
  readonly hidden?: boolean;
  readonly state?: string;
  /** An agent that understands images; absent: a tab of Claude is one. */
  readonly pics?: boolean;
};
type Step =
  | readonly ['list', readonly Row[]]
  | readonly ['page', string, number?]
  /** A new address of a page tab. */
  | readonly ['url', string, string]
  /** A tab made here; `false`: a plugin opened it and does not show it. */
  | readonly ['new', Row, false?]
  /** Dropped in the strip: before the tab at this place. */
  | readonly ['move', string, number]
  /** Dropped into a part. */
  | readonly ['drop', string, number]
  /** `host.pages.show` of a plugin: an agent goes beside the page. */
  | readonly ['beside', string]
  | readonly ['show', string]
  | readonly ['closing', string]
  | readonly ['close', string]
  | readonly ['hide', string]
  | readonly ['frame', boolean]
  | readonly ['part', number]
  | readonly ['layout', string]
  | readonly ['walk', 1 | -1]
  | readonly ['commit']
  | readonly ['cancel']
  | readonly ['exit', string]
  | readonly ['window', boolean]
  | readonly ['step', 1 | -1]
  | readonly ['wait', number];
type Seen = {
  readonly strip: readonly string[];
  readonly active: string;
  readonly recent: readonly string[];
  readonly walk: unknown;
  readonly parts: readonly string[] | null;
  readonly focus: number;
  readonly prevFocus: number;
  readonly restoring: unknown;
  readonly data: unknown;
  /** The tab that gets the screenshot. */
  readonly target: string;
  /** The order the daemon was given in this step. */
  readonly order: readonly string[] | null;
  /** The tabs the daemon was told about in this step. */
  readonly told: readonly string[];
};
/** Main lists the tabs in the order it was given; one it was not told of keeps its place (`reorder` of main/tabs.ts). */
const inOrder = (rows: readonly Row[], order: readonly string[]): Row[] => {
  const told = order.flatMap((sid) => rows.filter((r) => r.sid === sid));
  return rows.map((r) => (order.includes(r.sid) ? (told.shift() as Row) : r));
};
/** The kind of a page tab: the browser, or a plugin whose tabs are found by their address. */
const kindOfPage = (sid: string) => (sid === 'Q' ? 'markdown' : 'browser');
/** Keys that are all found are no keys: the legacy page empties the array at its next draw. */
const waiting = (keys: readonly unknown[] | null): unknown => (keys?.some((k) => k) ? keys : null);

/**
 * The legacy page with the layout of the file `saved`, before its first list. `passing`: as it is, a step of Ctrl+Tab makes
 * the agent it passes the last one (`lastAgent`). Without it such a step does not, and the rest is as it is: the one
 * difference the comparison allows (divergence: D-060).
 */
async function legacy(saved: unknown, passing = false) {
  const text = `
    let active = ''; let recent = []; let walk = null; let lay = null; let lastAgent = ''; let restoring = null; let restoreUntil = Infinity;
    let prevFocus = -1; let listed = false; let gripsFor = ''; let wantShow = ''; let bg = [];
    let creating = 0; let syncing = false; let dirty = false; let lastSync = 0;
    const L = Layout; const tabs = new Map(); const hiding = new Set(); const closing = new Set();
    const pane = () => ({ remove() {}, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, style: {} });
    const term = () => ({ term: { dispose() {}, reset() {}, cols: 80, rows: 24 }, fit() {}, focus() {}, notice() {} });
    const t = { log() {}, term: { list: async () => ({ sessions: world.map((s) => ({ alive: true, pics: s.kind === 'claude', ...s })) }), attach: async () => ({}), seen: (sid) => told.push(sid), reorder: async (sids) => { order = sids; return {}; }, create: async (kind, _c, _r, row) => ({ session: { alive: true, pics: kind === 'claude', ...row } }) } };
    const size = () => ({ cols: 80, rows: 24 });
    let order = null; let told = []; let seenSid = ''; let focus = true; const document = { hasFocus: () => focus };
    let world = [];
    const KermachSwitch = { setLog() {}, begin() {}, step(_n, f) { f(); } };
    const colorOf = (c) => c; const paintBg = () => {}; const syncSoon = () => {};
    const paint = () => {}; const paintWalk = () => {}; const saveLayout = () => {}; const refocus = () => {}; const fitVisible = () => {};
    let framed = false; const frameOn = () => framed;
    const addTab = (s) => { const x = { sid: s.sid, kind: s.kind, page: null, x: term(), pane: pane(), alive: true, state: String(s.state || ''), pics: !!s.pics }; tabs.set(s.sid, x); return x; };
    ${cut('const isAgent = (x)', '\n')}
    ${cut('function markSeen() {', "window.addEventListener('focus'")}
    ${cut('function agentTarget() {', '/** The agent input line')}
    const render = () => { ${cut('if (active !== seenSid)', '\n')} restoreStep(); };
    ${cut('const ordered = () => {', AFTER_ORDERED)}
    ${cut('function show(sid, walking, beside) {', '/**')}
    ${cut('const setFocus = (j)', '\n')}
    ${cut('function place(sid, beside) {', '/** Whether a tab is visible')}
    ${cut('const inOther = (sid)', '\n')}
    ${cut('function focusPart(j) {', '/** The index of the part containing')}
    ${cut('const kindOf = (x)', '\n')}
    ${cut('function keyOf(sid) {', '/** The tab for a key from the file')}
    ${cut('function findKey(k) {', '/** Tabs from the layout file')}
    ${cut('function restoreStep() {', '/** The layout is written')}
    ${cut('const layoutData = () =>', '\n')}
    ${cut('function setLayout(kind, fr, kinds) {', '/** The side panel and tab strip')}
    ${cut('function dropTab(sid) {', '/** Ctrl+Tab')}
    ${cut('function walkRecent(dir) {', '/**')}
    ${cut('function walkCommit() {', '/** Esc')}
    ${cut('function walkCancel() {', '// The Ctrl release')}
    ${cut('function stepTab(dir) {', '// A right click')}
    ${cut('function dropInPart(sid, j) {', "document.addEventListener('mouseup'")}
    ${cut('function moveTab(sid, at) {', "document.addEventListener('mousedown'")}
    ${cut('async function create(kind, opts', '// The "+" menu')}
    const pageApi = {
      ${cut('setTab: (sid, f) => {', '// A plugin asks to show')}
      ${cut('show: (/** @type {string} */ sid)', 'isActive:')}
    };
    ${cut('async function sync() {', '/**\n   * A list refresh')}
    // The layout from the file, as the page reads it before the first tabs (project-page.js:221-228).
    if (saved) {
      const n = L.COUNT[saved.kind];
      lay = { kind: saved.kind, fr: L.cleanFr(saved.kind, saved.fr), parts: new Array(n).fill(''), focus: Math.min(saved.focus || 0, n - 1) };
      restoring = Array.from({ length: n }, (_, j) => (saved.parts && saved.parts[j]) || null);
    }
    return {
      async run(s) {
        told = []; order = null;
        if (s[0] === 'list') {
          world = s[1];
          await sync();
          // The end of the start (project-page.js:2809-2814).
          if (!listed) { listed = true; render(); restoreUntil = Date.now() + 5000; }
        } else if (s[0] === 'page') {
          if (!tabs.has(s[1])) { tabs.set(s[1], { sid: s[1], kind: s[1] === 'Q' ? 'markdown' : 'browser', page: { focus() {} }, x: null, pane: pane(), alive: true, url: '', pos: s[2] ?? ordered().length }); render(); }
        } else if (s[0] === 'show') { hiding.delete(s[1]); if (tabs.has(s[1])) show(s[1]); else wantShow = s[1]; }
        else if (s[0] === 'url') pageApi.setTab(s[1], { url: s[2] });
        else if (s[0] === 'beside') pageApi.show(s[1]);
        else if (s[0] === 'new') await create(s[1].kind, s[1], true, s[2]);
        else if (s[0] === 'move') moveTab(s[1], s[2]);
        else if (s[0] === 'drop') dropInPart(s[1], s[2]);
        else if (s[0] === 'closing') { if (tabs.has(s[1])) closing.add(s[1]); }
        else if (s[0] === 'close') dropTab(s[1]);
        // onHide (project-page.js:2349-2355).
        else if (s[0] === 'hide') { if (tabs.has(s[1])) { hiding.add(s[1]); dropTab(s[1]); } }
        else if (s[0] === 'frame') framed = s[1];
        else if (s[0] === 'part') focusPart(lay && s[1] < lay.parts.length ? s[1] : -1);
        else if (s[0] === 'layout') setLayout(s[1]);
        else if (s[0] === 'walk') walkRecent(s[1]);
        else if (s[0] === 'commit') walkCommit();
        else if (s[0] === 'cancel') walkCancel();
        else if (s[0] === 'step') stepTab(s[1]);
        // onExit, and the focus of the window (project-page.js:87).
        else if (s[0] === 'exit') { const x = tabs.get(s[1]); if (x && !x.page && !closing.has(s[1])) { x.alive = false; render(); } }
        else if (s[0] === 'window') { focus = s[1]; if (focus) markSeen(); }
        // A tab that took its part inside a draw is told by the next draw, which comes with any event: here it comes at once.
        ${cut('if (active !== seenSid)', '\n')}
      },
      seen: () => ({
        strip: ordered().map((x) => x.sid), active, recent: [...recent], walk: walk && { list: [...walk.list], i: walk.i, from: walk.from },
        parts: lay && [...lay.parts], focus: lay ? lay.focus : 0, prevFocus, restoring: restoring && [...restoring], data: layoutData(), target: agentTarget(), told, order,
      }),
    };`;
  const shows = 'if (isAgent(tab)) lastAgent = sid;';
  if (text.split(shows).length !== 2) throw new Error(`${shows} is not where it was in renderer/project-page.js`);
  const body = passing ? text : text.replace(shows, 'if (isAgent(tab) && !walking) lastAgent = sid;');
  let now = 0;
  const layoutJs = new Function('window', `${read('renderer/layout.js')}\nreturn window.Layout;`)({}) as unknown;
  const page = new Function('saved', 'Layout', 'Date', body)(saved, layoutJs, { now: () => now }) as {
    run: (s: Step) => Promise<void>;
    seen: () => Seen & { restoring: readonly unknown[] | null };
  };
  return {
    run: async (s: Step) => {
      if (s[0] === 'wait') now += s[1];
      await page.run(s);
    },
    seen: (): Seen => {
      const s = page.seen();
      return JSON.parse(JSON.stringify({ ...s, restoring: waiting(s.restoring) })) as Seen;
    },
  };
}

const tabOf = ({ sid, kind, connecting = false, hidden = false, state = '', pics = kind === 'claude' }: Row): Tab => ({
  sid,
  kind,
  title: sid,
  color: '',
  runs: '',
  icon: '',
  bypass: false,
  warm: false,
  warmLast: null,
  state,
  alive: true,
  hidden,
  connecting,
  failed: false,
  notice: '',
  ...(pics && { pics }),
});

/** The new page on the same steps: the functions its messages call (frame.ts). */
function model(saved: unknown) {
  let tabs: Tabs = NO_TABS;
  let layout: LayoutModel = readLayout(saved);
  let revived = false;
  let framed = false;
  let now = 0;
  let until = Infinity;
  let focus = true;
  let told: string[] = [];
  let order: readonly string[] | null = null;
  const take = (next: { readonly tabs: Tabs; readonly layout: LayoutModel }) => {
    ({ tabs, layout } = next);
  };
  /** `keyed` and `partFocused` of frame.ts. */
  const settle = (out: { readonly tabs: Tabs; readonly layout: LayoutModel }) => {
    if (out.tabs !== tabs || out.layout !== layout) take(settled(out.tabs, out.layout, revived));
  };
  const step = (s: Step): void => {
    if (s[0] === 'list') {
      // `Listed` of frame.ts: the end of an agent is asked of the tabs before the list.
      const end = finished(tabs, s[1].map(tabOf));
      const next = listedIn(tabs, layout, s[1].map(tabOf), !revived);
      if (focus) told.push(end, ...next.passed);
      take(next);
      // The first list and a part that waits again start the 5 s (`LayoutWait`).
      if (!revived || next.waits) until = now + 5000;
      revived = true;
    } else if (s[0] === 'page') {
      const page = { sid: s[1], kind: kindOfPage(s[1]), title: '', color: '', icon: '' };
      take(settled(pageAdded(tabs, page, s[2]), layout, revived));
    } else if (s[0] === 'show') take(settled(shown(tabs, s[1]), layout, revived));
    else if (s[0] === 'url') take(settled(pageChanged(tabs, s[1], { url: s[2] }), layout, revived));
    else if (s[0] === 'beside') {
      // `Show` of a plugin: only a tab that is on the page.
      if (!tabs.panes.some((p) => p.sid === s[1])) return;
      const beside = tabs.panes.some((p) => p.sid === s[1] && p.pics);
      take(settled(shown(tabs, s[1]), layout, revived, beside));
    } else if (s[0] === 'new')
      take(
        settled(s[2] === false ? pluginOpened(tabs, tabOf(s[1]), false) : created(tabs, tabOf(s[1])), layout, revived),
      );
    else if (s[0] === 'move') {
      const next = moved(tabs, s[1], s[2]);
      if (next === tabs) return;
      order = reorderOf(next);
      take(settled(next, layout, revived));
    } else if (s[0] === 'drop') {
      // The mouse drops only what is in the strip, and only on a part that is there (`ended` of drag.ts).
      if (layout.lay && s[2] < layout.lay.parts.length && strip(tabs).includes(s[1])) {
        const out = merged(tabs, layout, dropped(stateOf(tabs, layout), stripOf(tabs), s[1], s[2]).state);
        take(settled(out.tabs, out.layout, revived));
      }
    } else if (s[0] === 'closing') {
      if (tabs.panes.some((p) => p.sid === s[1])) tabs = closing(tabs, s[1]);
    } else if (s[0] === 'close') take(leftIn(tabs, closed(tabs, s[1]), s[1], layout, revived));
    else if (s[0] === 'hide') take(leftIn(tabs, hidden(tabs, s[1]), s[1], layout, revived));
    else if (s[0] === 'frame') framed = s[1];
    else if (s[0] === 'part') {
      if (layout.lay && s[1] < layout.lay.parts.length && s[1] !== layout.lay.focus)
        settle(merged(tabs, layout, focused(stateOf(tabs, layout), s[1])));
    } else if (s[0] === 'layout') take(merged(tabs, layout, changed(stateOf(tabs, layout), stripOf(tabs), s[1])));
    else if (s[0] === 'walk') settle(walkedIn(tabs, layout, s[1]));
    else if (s[0] === 'commit') settle(walkEndedIn(tabs, layout));
    else if (s[0] === 'cancel') settle(walkCancelledIn(tabs, layout));
    else if (s[0] === 'step') settle(steppedIn(tabs, layout, s[1], framed));
    else if (s[0] === 'exit') tabs = exited(tabs, s[1], '', '');
    else if (s[0] === 'window') {
      focus = s[1];
      if (focus) told.push(tabs.active);
    } else {
      now += s[1];
      if (now > until) layout = { ...layout, late: true };
    }
  };
  /** `Glanced` of frame.ts after each step; a page tab is not told. */
  const run = (s: Step): void => {
    told = [];
    order = null;
    step(s);
    const out = looked(tabs, focus);
    tabs = out.tabs;
    told = [...told, out.tell].filter((sid) => tabs.panes.some((p) => p.sid === sid && !p.page));
  };
  const agents = () => inStrip(tabs).filter((p) => !p.page && p.alive && p.pics);
  return {
    run,
    seen: (): Seen =>
      JSON.parse(
        JSON.stringify({
          strip: strip(tabs),
          active: tabs.active,
          recent: tabs.recent,
          walk: tabs.walk && { list: tabs.walk.list, i: tabs.walk.i, from: tabs.walk.from },
          parts: layout.lay && layout.lay.parts,
          focus: layout.lay ? layout.lay.focus : 0,
          prevFocus: layout.prevFocus,
          restoring: waiting(layout.restoring),
          data: dataOf(stateOf(tabs, layout), stripOf(tabs)),
          target: agentTargetOf(agents(), tabs.recent, tabs.active, tabs.agent),
          told,
          order,
        }),
      ) as Seen,
  };
}

/** The states of a page over the steps, for the record. Main lists the tabs in the order the page gave it. */
const states = async (page: { run: (s: Step) => unknown; seen: () => Seen }, steps: readonly Step[]) => {
  const start = page.seen();
  const out: Seen[] = [];
  let order: readonly string[] = [];
  for (const step of steps) {
    await page.run(step[0] === 'list' ? ['list', inOrder(step[1], order)] : step);
    out.push(page.seen());
    order = out.at(-1)?.order ?? order;
  }
  return [start, steps, out] as const;
};
const runs = recordedRuns('list-runs');

/**
 * The new page on the steps gives the recorded states; and, until S10, both pages on the same steps are equal after each.
 * `name`: a drawn run. The answer is the last state.
 */
async function same(steps: readonly Step[], saved: unknown = null, name = ''): Promise<Seen> {
  const key = name || runs.key();
  // What runs the legacy page goes with it (S10): this line, and all below `runs.now` (then the answer is its last state).
  runs.legacy(key, await states(await legacy(saved), steps), !!name);
  runs.now(key, await states(model(saved), steps), !!name);

  const old = await legacy(saved);
  const now = model(saved);
  let order: readonly string[] = [];
  for (const [n, step] of steps.entries()) {
    const s: Step = step[0] === 'list' ? ['list', inOrder(step[1], order)] : step;
    await old.run(s);
    now.run(s);
    expect(now.seen(), `${name} after step ${n + 1}: ${JSON.stringify(s)}`).toEqual(old.seen());
    order = old.seen().order ?? order;
  }
  return old.seen();
}

const sh = (sid: string, connecting = false): Row => ({ sid, kind: 'shell', connecting });
const cl = (sid: string, connecting = false): Row => ({ sid, kind: 'claude', connecting });

/** Steps drawn from a fixed seed over a daemon that starts its tabs again, adds and loses them. */
function drawn(seed: number, n: number): Step[] {
  let x = seed;
  const rnd = (k: number) => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return Math.floor(x / 65536) % k;
  };
  let world: Row[] = [sh('a'), cl('b'), sh('c'), cl('d')];
  let made = 0;
  const pages = ['P', 'Q'];
  const any = () => [...world.map((r) => r.sid), ...pages][rnd(world.length + pages.length)] as string;
  // Main may ask to show a tab before the first list.
  const out: Step[] = rnd(3)
    ? [['list', world]]
    : [
        ['show', any()],
        ['list', world],
      ];
  while (out.length < n) {
    const r = rnd(54);
    if (r > 51) {
      // The answer of `term:create` comes before the list that has the tab.
      const row = { sid: `m${++made}`, kind: rnd(2) ? 'shell' : 'claude' };
      world = [...world, row];
      out.push(rnd(3) ? ['new', row] : ['new', row, false]);
      if (rnd(2)) out.push(['list', world]);
    } else if (r > 48) out.push(['move', any(), rnd(7)]);
    else if (r > 45) out.push(['url', pages[rnd(2)] as string, ['', 'one', 'two'][rnd(3)] as string]);
    else if (r > 42) out.push(['drop', any(), rnd(4)]);
    else if (r > 40) out.push(['beside', any()]);
    else if (r > 37) {
      // The agents work, ask and finish; an agent started by hand in a terminal is recognised, and it ends.
      world = world.map((t) => {
        const d = rnd(4);
        return d === 3
          ? { ...t, pics: !(t.pics ?? t.kind === 'claude') }
          : d
            ? { ...t, state: ['', 'working', 'waiting', 'done'][rnd(4)] as string }
            : t;
      });
      out.push(['list', world]);
    } else if (r === 37) out.push(['window', !!rnd(3)]);
    else if (r === 36) out.push(['exit', any()]);
    else if (r === 35) {
      // An agent, then a page tab, a walk over the others and Esc.
      out.push(['show', any()], ['show', pages[rnd(2)] as string], ['walk', 1], ['walk', 1], ['cancel']);
    } else if (r === 34) out.push(['frame', !rnd(2)]);
    else if (r > 31) {
      // A tab goes to the background; the next list may not say so yet, and a tab asked for comes back.
      const t = world[rnd(world.length || 1)];
      if (!t) continue;
      out.push(['hide', t.sid]);
      if (rnd(3)) world = world.map((x) => (x === t ? { ...x, hidden: true } : x));
    } else if (r === 31) {
      const t = world.find((x) => x.hidden);
      if (!t) continue;
      world = world.map((x) => (x === t ? { ...x, hidden: false } : x));
      out.push(['show', t.sid], ['list', world]);
    } else if (r === 30) {
      // A tab leaves the list and stays on the page.
      const lost = rnd(world.length || 1);
      world = world.filter((_, i) => i !== lost);
      out.push(['list', world]);
    } else if (r < 3) {
      // A daemon restart: some tabs wait for their start.
      world = world.map((t) => (rnd(2) ? { ...t, connecting: true } : t));
      out.push(['list', world]);
    } else if (r < 10) {
      // Each one that waits comes back under another sid, is not in the list yet, or still waits.
      world = world.flatMap((t) => {
        const d = t.connecting ? rnd(4) : 9;
        return d < 2 ? [{ sid: `${t.sid[0]}${++made}`, kind: t.kind }] : d === 2 ? [] : [t];
      });
      out.push(['list', world]);
    } else if (r < 12) {
      world = [...world, { sid: `n${++made}`, kind: rnd(2) ? 'shell' : 'claude' }];
      out.push(['list', world]);
    } else if (r < 13) out.push(['page', pages[rnd(2)] as string, rnd(5)]);
    else if (r < 17) out.push(['show', any()]);
    else if (r < 18) {
      const sid = any();
      world = world.filter((t) => t.sid !== sid);
      out.push(['close', sid]);
    } else if (r < 19) out.push(['closing', any()]);
    else if (r < 21) out.push(['part', rnd(4)]);
    else if (r < 23) out.push(['layout', ['one', 'cols2', 'cols3', 'grid4'][rnd(4)] as string]);
    else if (r < 25) out.push(['walk', rnd(2) ? 1 : -1]);
    else if (r < 26) out.push(['commit']);
    else if (r < 27) out.push(['cancel']);
    else if (r < 28) out.push(['step', rnd(2) ? 1 : -1]);
    else out.push(['wait', [1000, 4000, 5001][rnd(3)] as number]);
  }
  return out;
}

const COLS2: Step = ['layout', 'cols2'];

describe('a new list on the new page against the legacy page', () => {
  it('P35: a tab that the daemon started again takes the part of the old one, in the focused part and in another', async () => {
    const seen = await same([
      ['list', [sh('a', true), sh('b', true), sh('c')]],
      COLS2,
      ['list', [sh('a2'), sh('b2'), sh('c')]],
    ]);
    expect(seen).toMatchObject({ parts: ['a2', 'b2'], active: 'a2', focus: 0 });
  });

  it('P35: a new one that comes with a later list takes the part within 5 s of the loss; until then the file keeps its kind and place', async () => {
    const steps: Step[] = [
      ['list', [sh('a'), cl('b', true), cl('c', true)]],
      COLS2,
      ['part', 1],
      // Later than 5 s after the first list: the wait begins again with the loss.
      ['wait', 60_000],
      ['list', [sh('a')]],
    ];
    expect(await same(steps)).toMatchObject({
      parts: ['a', ''],
      active: '',
      restoring: [null, { kind: 'claude', n: 0 }],
    });
    expect(await same([...steps, ['wait', 4000], ['list', [sh('a'), cl('b2'), cl('c2')]]])).toMatchObject({
      parts: ['a', 'b2'],
      active: 'b2',
    });
    expect(await same([...steps, ['wait', 5001], ['list', [sh('a'), cl('b2'), cl('c2')]]])).toMatchObject({
      parts: ['a', ''],
      active: '',
    });
  });

  it('P35: two tabs of one kind in two parts come back each into its own, whichever is started first', async () => {
    const start: Step[] = [
      ['list', [cl('a', true), cl('b', true), cl('c')]],
      COLS2,
      ['show', 'c'],
      ['show', 'b'],
      ['wait', 9000],
    ];
    await same([...start, ['list', [cl('a', true), cl('b2'), cl('c')]], ['list', [cl('a2'), cl('b2'), cl('c')]]]);
    await same([...start, ['list', [cl('b2'), cl('c')]], ['list', [cl('a2'), cl('b2'), cl('c')]]]);
  });

  it('P34: an empty part with the focus stays empty when a list comes, the first one too', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [{ sid: 'a', kind: 'shell', n: 0 }, null], focus: 1 };
    const steps: Step[] = [
      ['list', [sh('a'), sh('b')]],
      ['list', [sh('a'), sh('b'), sh('c')]],
    ];
    expect(await same(steps, saved)).toMatchObject({ parts: ['a', ''], active: '', focus: 1 });
  });

  it('P19, P35: with no layout the replaced tab gives its place in the strip, a page tab counted', async () => {
    const start: Step[] = [
      ['list', [sh('a'), sh('b', true)]],
      ['page', 'P', 2],
      ['show', 'b'],
    ];
    await same([...start, ['list', [sh('a')]]]);
    await same([...start, ['list', [sh('a'), sh('b2')]]]);
    await same([
      ['page', 'P', 0],
      ['list', []],
    ]);
  });

  it('P19: a tab that left the list stays, and it is the one in the place of a tab that is gone', async () => {
    const seen = await same([
      ['list', [sh('a'), sh('b', true), sh('c')]],
      ['show', 'b'],
      ['list', [sh('a')]],
    ]);
    expect(seen).toMatchObject({ strip: ['a', 'c'], active: 'c' });
  });

  it('P34, P35: a tab that main asks to show comes with the list that replaces the one in the focused part', async () => {
    await same([['list', [sh('a', true), cl('b')]], COLS2, ['show', 'x'], ['list', [sh('a2'), cl('b'), cl('x')]]]);
    // A click meanwhile does not take the wish back (`wantShow`).
    const start: Step[] = [
      ['list', [sh('a'), sh('b')]],
      ['show', 'x'],
      ['show', 'b'],
    ];
    expect(await same([...start, ['list', [sh('a'), sh('b'), sh('x')]]])).toMatchObject({ active: 'x' });
  });

  it('P19: a tab goes to the background: a page tab to the right moves by one place, the neighbour of the strip opens, the walk ends', async () => {
    const start: Step[] = [
      ['list', [sh('a'), sh('b'), sh('c')]],
      ['page', 'P', 1],
    ];
    expect(await same([...start, ['hide', 'a']])).toMatchObject({ strip: ['P', 'b', 'c'], active: 'P' });
    expect(await same([...start, ['walk', 1], ['hide', 'c']])).toMatchObject({ walk: null });
    await same([...start, COLS2, ['part', 1], ['show', 'b'], ['hide', 'b']]);
  });

  it('P36: in the themes with the new frame the step goes through the agents and then the pages, in a layout too', async () => {
    const start: Step[] = [
      ['list', [sh('a'), sh('b'), sh('c')]],
      ['page', 'P', 1],
    ];
    expect(await same([...start, ['step', 1]])).toMatchObject({ active: 'P' });
    const framed: Step[] = [...start, ['frame', true]];
    expect(await same([...framed, ['step', 1]])).toMatchObject({ active: 'b' });
    expect(await same([...framed, ['step', -1]])).toMatchObject({ active: 'P' });
    // The page tab is in the second part, and the step passes over it.
    expect(await same([...framed, COLS2, ['show', 'c'], ['step', 1]])).toMatchObject({
      active: 'a',
      parts: ['a', 'P'],
    });
  });

  it('P24: an agent that finishes in the tab on the screen is told as looked at, not without the focus of the window', async () => {
    const at = (state: string): Step => [
      'list',
      [
        { ...cl('a'), state },
        { ...cl('b'), state },
      ],
    ];
    expect(await same([at('working'), at('done')])).toMatchObject({ active: 'a', told: ['a'] });
    expect(await same([at('working'), at('done'), at('done')])).toMatchObject({ told: [] });
    expect(await same([at('working'), at('done'), at('working'), at('done')])).toMatchObject({ told: ['a'] });
    expect(await same([at('working'), ['window', false], at('done')])).toMatchObject({ told: [] });
    // The focus that comes back tells it.
    expect(await same([at('working'), ['window', false], at('done'), ['window', true]])).toMatchObject({ told: ['a'] });
  });

  // divergence: D-060
  it('D-060: an agent that a cancelled Ctrl+Tab only passed does not get the screenshot, the one chosen last does', async () => {
    const start: Step[] = [
      ['list', [cl('a'), cl('b'), cl('c')]],
      ['page', 'P'],
      ['show', 'b'],
      ['show', 'a'],
      ['show', 'P'],
    ];
    expect(await same(start)).toMatchObject({ active: 'P', target: 'a' });
    // P, a, b: the walk stands on "b" when it is taken back. The legacy page as it is gives it to "b".
    const back: Step[] = [...start, ['walk', 1], ['walk', 1], ['cancel']];
    const old = await legacy(null, true);
    for (const s of back) await old.run(s);
    expect(old.seen()).toMatchObject({ active: 'P', target: 'b' });
    expect(await same(back)).toMatchObject({ active: 'P', target: 'a' });
    // Ctrl released on a plain terminal: the agents passed on the way were not chosen either.
    const start2: Step[] = [
      ['list', [cl('a'), cl('b'), sh('c')]],
      ['page', 'P'],
      ...(['c', 'b', 'a', 'P'] as const).map((sid): Step => ['show', sid]),
    ];
    const onto: Step[] = [...start2, ['walk', 1], ['walk', 1], ['walk', 1], ['commit']];
    const asIs = await legacy(null, true);
    for (const s of onto) await asIs.run(s);
    expect(asIs.seen()).toMatchObject({ active: 'c', target: 'b' });
    expect(await same(onto)).toMatchObject({ active: 'c', target: 'a' });
    // The one the walk ended on is chosen, on both pages.
    const chosen: Step[] = [...start, ['walk', 1], ['walk', 1], ['commit'], ['show', 'P']];
    expect(await same(chosen)).toMatchObject({ active: 'P', target: 'b' });
  });

  it('B5: an agent recognised in a terminal shown later than the last agent gets the screenshot', async () => {
    const steps: Step[] = [
      ['list', [cl('a'), sh('b')]],
      ['page', 'P'],
      ['show', 'a'],
      ['show', 'b'],
      ['show', 'P'],
    ];
    expect(await same(steps)).toMatchObject({ target: 'a' });
    expect(await same([...steps, ['list', [cl('a'), { ...sh('b'), pics: true }]]])).toMatchObject({ target: 'b' });
  });

  // The runs that found these differences, cut to the steps that matter. The drawn runs below may miss them.
  const laid = (...parts: unknown[]) => ({ v: 1, kind: 'cols2', fr: [0.5], parts, focus: 0 });
  it('P24: the tab that has the focused part before the one main asked to show is told as looked at too (t1470)', async () => {
    const steps: Step[] = [
      ['show', 'd'],
      ['list', [sh('a'), cl('b'), sh('c'), cl('d')]],
    ];
    expect(await same(steps, laid({ sid: 'c', kind: 'shell', n: 1 }, null))).toMatchObject({
      active: 'd',
      told: ['c', 'd'],
    });
    // The same tab: told once.
    expect(await same(steps, laid({ sid: 'd', kind: 'claude', n: 1 }, null))).toMatchObject({ told: ['d'] });
  });

  it('P35: a part that waits takes its tab at once when one is moved in the strip (t398)', async () => {
    const waits = laid({ sid: 'a', kind: 'shell', n: 0 }, { sid: 'gone', kind: 'shell', n: 0 });
    const steps: Step[] = [
      ['list', [sh('a'), sh('b')]],
      ['move', 'a', 2],
    ];
    expect(await same(steps, waits)).toMatchObject({ order: ['b', 'a'], parts: ['a', 'b'], restoring: null });
    // The 5 s are over: it is not placed any more.
    expect(await same([steps[0] as Step, ['wait', 5001], steps[1] as Step], waits)).toMatchObject({ parts: ['a', ''] });
  });

  it('P35: a part that waits takes a tab that a plugin opened and does not show, at once; in the focused part it is on the screen', async () => {
    const steps: Step[] = [
      ['list', [cl('b'), sh('a')]],
      ['new', cl('m'), false],
    ];
    const gone = { sid: 'gone', kind: 'claude', n: 1 };
    const a = { sid: 'a', kind: 'shell', n: 0 };
    expect(await same(steps, laid(a, gone))).toMatchObject({ active: 'a', parts: ['a', 'm'], told: [] });
    expect(await same(steps, laid(gone, a))).toMatchObject({ active: 'm', parts: ['m', 'a'], told: ['m'] });
  });

  it('P35: when main asks to show a tab, a part that waits takes its tab before the part of the one started again does', async () => {
    const steps: Step[] = [
      ['list', [sh('a', true)]],
      ['show', 'Q'],
      ['page', 'Q'],
      ['list', [sh('a2')]],
    ];
    const waits = laid({ sid: 'a', kind: 'shell', n: 0 }, { sid: 'gone', kind: 'shell', n: 0 });
    expect(await same(steps, waits)).toMatchObject({ active: 'Q', parts: ['Q', 'a2'] });
  });

  it('P34: a plugin that asks to show a tab that is not on the page: nothing, now and when it comes', async () => {
    const steps: Step[] = [
      ['list', [sh('a')]],
      ['beside', 'b'],
      ['list', [sh('a'), cl('b')]],
    ];
    expect(await same(steps)).toMatchObject({ active: 'a' });
  });

  it('P19, P20, P24, P34, P35, P36, B5: 200 drawn runs of 60 steps', async () => {
    // Every other run opens with a layout of the file: sids of a daemon that is gone, or that lives, and a page tab that
    // comes before the first list or after it.
    const file = (seed: number) => ({
      v: 1,
      kind: seed % 4 ? 'cols3' : 'grid4',
      fr: [0.3, 0.6],
      parts: [
        { sid: seed % 3 ? 'z' : 'c', kind: 'shell', n: 1 },
        { sid: 'P', kind: 'browser', url: '' },
        { sid: seed % 5 ? 'b' : 'y', kind: 'claude', n: seed % 2 },
        null,
      ],
      focus: seed % 3,
    });
    for (let seed = 1; seed <= 200; seed++) {
      const steps = drawn(seed, 60);
      if (seed % 3 === 0) steps.unshift(['page', 'P', seed % 5]);
      await same(steps, seed % 2 ? null : file(seed), `seed ${seed}`);
    }
    // Thirty steps to be read, of a run with a layout of the file.
    await same(drawn(2, 30), file(2));
  });
});
