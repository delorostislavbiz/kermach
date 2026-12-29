// The page tabs of the plugins and their items of the menu "+" on the new project page (docs/renderer-inventory.md P13,
// P28, S14; docs/renderer-design.md §6.1), request 16 of S7, part 2a: `host.pages` of renderer/project-page.js
// (`addPageTab`, `pageApi`, `ordered`, `dropTab`). The model of the tabs is checked as functions; the work of the mount
// (`plugins/pages.ts`) over a fake document; the page over the fake bridge. A real page of a plugin in a hidden window is
// test/smoke/project-next.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Queue, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { tabOf } from '../../renderer/next/src/adapter/terminals.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { makePages } from '../../renderer/next/src/plugins/pages.ts';
import { Plugins } from '../../renderer/next/src/plugins/places.ts';
import {
  closed,
  inStrip,
  listed,
  lost,
  moved,
  NO_TABS,
  PAGE_END,
  pageAdded,
  pageChanged,
  reorderOf,
  type Tabs,
} from '../../renderer/next/src/project/tabs.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { stubPage } from './projects-page.mts';

const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const session = (sid: string, more: Record<string, unknown> = {}) =>
  ({ sid, kind: 'claude', title: sid, color: '', icon: 'bot', alive: true, ...more }) as never;
const terms = (...sids: string[]): Tabs =>
  listed(
    NO_TABS,
    sids.map((sid) => tabOf(session(sid))),
  );
const page = (sid: string) => ({ sid, kind: 'md', title: sid, color: '#20A98C', icon: 'file' });
const strip = (now: Tabs) => inStrip(now).map((p) => p.sid);

describe('renderer/next: the page tabs in the model of the tabs, request 16 of S7', () => {
  it('P13, t133: a page tab stands at its place among the terminals, at the end when there are fewer of them', () => {
    let now = pageAdded(terms('a', 'b'), page('m'), 1);
    expect(strip(now)).toEqual(['a', 'm', 'b']);
    now = pageAdded(now, page('far'), 9);
    expect(strip(now)).toEqual(['a', 'm', 'b', 'far']);
    // No place: the end of the strip, as `ordered().length`; Infinity: always the end.
    now = pageAdded(now, page('next'), undefined);
    expect(now.panes.find((p) => p.sid === 'next')?.page?.pos).toBe(4);
    now = pageAdded(now, page('end'), Infinity);
    expect(now.panes.find((p) => p.sid === 'end')?.page?.pos).toBe(PAGE_END);
    // A place that is no index is the end too.
    expect(pageAdded(terms('a'), page('x'), 0.5).panes.at(-1)?.page?.pos).toBe(1);
    // The same sid again: nothing changes (`addPageTab` gives the one it has).
    expect(pageAdded(now, { ...page('m'), title: 'other' }, 0)).toBe(now);
  });

  it('P13: a new list keeps the page tab, a lost link does not end it, main is not asked to order it', () => {
    let now = pageAdded(terms('a', 'b'), page('m'), 1);
    now = listed(now, [tabOf(session('b')), tabOf(session('a')), tabOf(session('c'))]);
    expect(strip(now)).toEqual(['b', 'm', 'a', 'c']);
    now = lost(now, 'no link');
    const m = now.panes.find((p) => p.sid === 'm');
    expect([m?.alive, m?.lost, m?.notice]).toEqual([true, false, '']);
    expect(now.panes.find((p) => p.sid === 'a')?.lost).toBe(true);
    expect(reorderOf(now)).toEqual(['b', 'a', 'c']);
  });

  it('P13, t133: closing a tab moves the page tabs to its right one place left; a move gives a page its new place', () => {
    let now = pageAdded(pageAdded(terms('a', 'b', 'c'), page('m'), 2), page('end'), Infinity);
    expect(strip(now)).toEqual(['a', 'b', 'm', 'c', 'end']);
    now = closed(now, 'a');
    expect(now.panes.find((p) => p.sid === 'm')?.page?.pos).toBe(1);
    expect(now.panes.find((p) => p.sid === 'end')?.page?.pos).toBe(PAGE_END);
    expect(strip(now)).toEqual(['b', 'm', 'c', 'end']);
    now = moved(now, 'm', 3);
    expect(strip(now)).toEqual(['b', 'c', 'm', 'end']);
    expect(now.panes.find((p) => p.sid === 'm')?.page?.pos).toBe(2);
    expect(now.order).toEqual(['b', 'c']);
  });

  it('t1961: setTab changes the title, the address, the colour, the icon and the sign of work of a page tab only', () => {
    let now = pageAdded(terms('a'), page('m'), undefined);
    now = pageChanged(now, 'm', { title: 'Doc', url: 'docs/a.md', busy: true, color: '#ff0000', icon: 'globe' });
    expect(now.panes.find((p) => p.sid === 'm')).toMatchObject({
      title: 'Doc',
      color: '#ff0000',
      icon: 'globe',
      page: { url: 'docs/a.md', busy: true },
    });
    // Empty words keep what there was.
    now = pageChanged(now, 'm', { title: '' });
    expect(now.panes.find((p) => p.sid === 'm')?.title).toBe('Doc');
    expect(pageChanged(now, 'a', { title: 'no' }).panes[0]?.title).toBe('a');
  });

  it('§6.1: the conversations of a terminal come with the list and change with it', () => {
    let now = listed(NO_TABS, [tabOf(session('a', { claudeSessionId: 'c1' })), tabOf(session('b'))]);
    expect(now.panes.map((p) => [p.claudeSessionId, p.codexSessionId])).toEqual([
      ['c1', undefined],
      [undefined, undefined],
    ]);
    now = listed(now, [tabOf(session('a', { claudeSessionId: 'c2' })), tabOf(session('b', { codexSessionId: 'x' }))]);
    expect(now.panes.map((p) => [p.claudeSessionId, p.codexSessionId])).toEqual([
      ['c2', undefined],
      [undefined, 'x'],
    ]);
  });
});

type El = {
  id: string;
  tag: string;
  className: string;
  dataset: Record<string, string>;
  children: El[];
  parent: El | null;
  classList: {
    add: (...c: string[]) => void;
    toggle: (c: string, on: boolean) => void;
    contains: (c: string) => boolean;
  };
  appendChild: (c: El) => El;
  remove: () => void;
  addEventListener: (type: string, on: () => void, capture: boolean) => void;
  /** An event in it, for the listeners of the capture phase: a plugin cannot stop it before them. */
  fire: (type: string) => void;
};
/** A document with #panes, enough for the pages: elements, their classes, their parent. */
const fakeDoc = () => {
  const make = (tag: string): El => {
    const classes = new Set<string>();
    const heard: [string, () => void][] = [];
    const el: El = {
      id: '',
      tag,
      get className() {
        return [...classes].join(' ');
      },
      set className(v: string) {
        classes.clear();
        for (const c of v.split(/\s+/).filter(Boolean)) classes.add(c);
      },
      dataset: {},
      children: [],
      parent: null,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        toggle: (c, on) => {
          if (on) classes.add(c);
          else classes.delete(c);
        },
        contains: (c) => classes.has(c),
      },
      appendChild: (c) => {
        c.parent = el;
        el.children.push(c);
        return c;
      },
      remove: () => {
        if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el);
        el.parent = null;
      },
      addEventListener: (type, on, capture) => {
        if (capture) heard.push([type, on]);
      },
      fire: (type) => heard.filter(([t]) => t === type).forEach(([, on]) => on()),
    };
    return el;
  };
  const panes = make('div');
  panes.id = 'panes';
  return { panes, doc: { createElement: make, getElementById: (id: string) => (id === 'panes' ? panes : null) } };
};

describe('renderer/next: host.pages of the plugins, request 16 of S7', () => {
  const setup = () => {
    const { panes, doc } = fakeDoc();
    const told: unknown[] = [];
    let active = 'a';
    const pages = makePages(doc as never, (t) => void told.push(t), {
      isActive: (sid) => sid === active,
      strip: () => 2,
    });
    return { panes, told, pages, show: (sid: string) => void (active = sid) };
  };

  it('P13: addTab puts a page in #panes and gives it at once, with its place; the same sid gives the same tab', () => {
    const { panes, told, pages } = setup();
    const focus = vi.fn();
    const tab = pages.api.addTab({ sid: 'md:1', kind: 'md', title: 'a.md', icon: 'file', color: '#20A98C', focus });
    expect(panes.children).toHaveLength(1);
    expect(tab.pane).toBe(panes.children[0]);
    expect([tab.pane.className, tab.pane.dataset['sid'], tab.sid, tab.pos]).toEqual(['pane page', 'md:1', 'md:1', 2]);
    // The plugin writes into it at once, and keeps its own class.
    tab.pane.classList.add('mdpane');
    expect(told).toEqual([
      { what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '#20A98C', icon: 'file', pos: 2 },
    ]);
    expect(pages.api.addTab({ sid: 'md:1', kind: 'md', title: 'b', icon: '', color: '' })).toBe(tab);
    expect(told).toHaveLength(1);
    // The next one before the page has said its tabs again stands after the first.
    expect(pages.api.addTab({ sid: 'md:2', kind: 'md', title: 'b', icon: '', color: '' }).pos).toBe(3);
    expect(pages.api.addTab({ sid: 'h', kind: 'history', title: 'h', icon: '', color: '', pos: Infinity }).pos).toBe(
      Infinity,
    );
    expect(told.at(-1)).toMatchObject({ sid: 'h', pos: PAGE_END });
    expect(pages.api.addTab({ sid: 'r', kind: 'x', title: 'r', icon: '', color: '', pos: 0 }).pos).toBe(0);
  });

  it('P13: removeTab calls the close of the plugin, takes the page out and tells the page; another sid is nothing', () => {
    const { panes, told, pages } = setup();
    const close = vi.fn(() => true);
    pages.api.addTab({ sid: 'g', kind: 'gitdiff', title: 'g', icon: '', color: '', close });
    pages.api.removeTab('a');
    pages.api.removeTab('g');
    expect(close).toHaveBeenCalledTimes(1);
    expect(panes.children).toHaveLength(0);
    expect(told.at(-1)).toEqual({ what: 'dropped', sid: 'g' });
    pages.api.removeTab('g');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('P18, t220, t705: close asks the plugin; false, a promise of false or a throw keeps the page; closeSilently knows a page', async () => {
    const { panes, told, pages } = setup();
    let answer: unknown = false;
    const close = vi.fn(() => answer);
    pages.api.addTab({ sid: 'm', kind: 'md', title: 'm', icon: '', color: '', close });
    pages.api.addTab({ sid: 'n', kind: 'md', title: 'n', icon: '', color: '' });
    const at = told.length;
    await pages.close('m');
    answer = Promise.resolve(false);
    await pages.close('m');
    close.mockImplementationOnce(() => {
      throw new Error('no');
    });
    await pages.close('m');
    expect([close.mock.calls.length, panes.children.length, told.length]).toEqual([3, 2, at]);
    answer = Promise.resolve(true);
    await pages.close('m');
    expect([panes.children.length, told.at(-1)]).toEqual([1, { what: 'dropped', sid: 'm' }]);
    // Without its own close a page closes at once; a sid it does not have is nothing.
    await pages.close('n');
    await pages.close('a');
    expect([panes.children.length, told.at(-1), told.length]).toEqual([0, { what: 'dropped', sid: 'n' }, at + 2]);
    // caps.tabs.closeSilently is not for a page tab (project-page.js:1124).
    pages.api.addTab({ sid: 'o', kind: 'md', title: 'o', icon: '', color: '' });
    expect([pages.has('o'), pages.has('a')]).toEqual([true, false]);
  });

  it('t1961: setTab of a page goes to the page, of another tab not; show of any tab goes to the page', () => {
    const { told, pages } = setup();
    pages.api.addTab({ sid: 'm', kind: 'md', title: 'm', icon: '', color: '' });
    pages.api.setTab('m', { title: 'Doc', url: 'a.md', busy: true });
    pages.api.setTab('a', { title: 'no' });
    pages.api.show('a');
    expect(told.slice(1)).toEqual([
      { what: 'pageSet', sid: 'm', title: 'Doc', url: 'a.md', busy: true },
      { what: 'show', sid: 'a' },
    ]);
    expect(pages.api.isActive('a')).toBe(true);
    expect(pages.api.isActive('m')).toBe(false);
  });

  it('P13: a colour that is not one is grey in the tab the plugin keeps, as the legacy `addPageTab` (project-page.js:489)', () => {
    const { pages } = setup();
    const color = (sid: string, given: string) =>
      pages.api.addTab({ sid, kind: 'md', title: 'm', icon: 'file', color: given }).color;
    expect([color('m', '#8C00FF'), color('n', 'red'), color('o', '')]).toEqual(['#8C00FF', '#737373', '#737373']);
  });

  it('t1961: setTab changes the tab the plugin keeps at once, as the legacy one (project-page.js:2375)', () => {
    const { pages } = setup();
    const tab = pages.api.addTab({ sid: 'm', kind: 'md', title: 'm', icon: 'file', color: '#20A98C' });
    pages.api.setTab('m', { title: 'Doc', url: 'a.md', color: '#8C00FF', icon: 'globe', busy: true });
    const all = { title: 'Doc', url: 'a.md', color: '#8C00FF', icon: 'globe', busy: true };
    expect(tab).toMatchObject(all);
    // Empty words keep what there was, an empty address does not.
    pages.api.setTab('m', { title: '', color: '', icon: '' });
    expect(tab).toMatchObject(all);
    pages.api.setTab('m', { url: '', busy: false, color: 'red' });
    expect(tab).toMatchObject({ ...all, url: '', busy: false, color: '#737373' });
  });

  it('P13, t133: the page tells the places and the tab on the screen; the shown page has `on` and gets the focus after', async () => {
    const { panes, pages } = setup();
    const focus = vi.fn();
    const tab = pages.api.addTab({ sid: 'm', kind: 'md', title: 'm', icon: '', color: '', focus });
    pages.seen([{ sid: 'm', pos: 5 }], 'm', 0);
    expect(tab.pos).toBe(5);
    expect(tab.pane.classList.contains('on')).toBe(true);
    expect(focus).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(focus).toHaveBeenCalledTimes(1);
    pages.seen([{ sid: 'm', pos: PAGE_END }], 'a', 0);
    expect([tab.pos, tab.pane.classList.contains('on')]).toEqual([Infinity, false]);
    // A click on the shown tab asks the focus again.
    pages.seen([{ sid: 'm', pos: 1 }], 'm', 0);
    pages.seen([{ sid: 'm', pos: 1 }], 'm', 1);
    await new Promise((r) => setTimeout(r, 0));
    expect(focus).toHaveBeenCalledTimes(3);
    // In a layout the page says which page is in a part, the focused one, and its place; out of it the place goes.
    const set: Record<string, string> = {};
    Object.assign(tab.pane, {
      style: {
        setProperty: (k: string, v: string) => void (set[k] = v),
        removeProperty: (k: string) => delete set[k],
      },
    });
    pages.seen([{ sid: 'm', pos: 1, on: true, focus: true, style: { left: '0%', width: '50%' } }], 'a', 1);
    expect([tab.pane.classList.contains('on'), tab.pane.classList.contains('focus'), set]).toEqual([
      true,
      true,
      { left: '0%', width: '50%' },
    ]);
    pages.seen([{ sid: 'm', pos: 1, on: false, focus: false, style: {} }], 'a', 1);
    expect([tab.pane.classList.contains('on'), tab.pane.classList.contains('focus'), set]).toEqual([false, false, {}]);
    // The page closed it another way: the element goes, the plugin's close is not called again.
    pages.seen([], 'a', 1);
    expect(panes.children).toHaveLength(0);
  });

  it('P17, t220: a page whose plugin gives `look` says so; the look goes on the tab the plugin keeps, then the redraw, then its `look`', () => {
    const { told, pages } = setup();
    const steps: unknown[] = [];
    const tab = pages.api.addTab({
      sid: 'm',
      kind: 'md',
      title: 'm',
      icon: 'file',
      color: '#20A98C',
      look: (look) => void steps.push(['look', look, tab.color, tab.icon]),
    });
    pages.api.addTab({ sid: 'n', kind: 'md', title: 'n', icon: 'file', color: '#20A98C' });
    expect(told.map((t) => (t as { look?: boolean }).look)).toEqual([true, undefined]);
    const redraw = () => void steps.push(['redraw', tab.color, tab.icon]);
    pages.look('m', { color: '#8C00FF', icon: 'globe' }, redraw);
    expect(steps).toEqual([
      ['redraw', '#8C00FF', 'globe'],
      ['look', { color: '#8C00FF', icon: 'globe' }, '#8C00FF', 'globe'],
    ]);
    // A page that has gone meanwhile: the page is drawn again, no plugin is asked.
    pages.look('gone', { color: '#8C00FF', icon: 'globe' }, redraw);
    expect(steps).toHaveLength(3);
  });

  it('P17: a `look` that throws is an unhandled rejection, as in the legacy async `tabMenu`: the page goes on', async () => {
    const { pages } = setup();
    const fault = new Error('look');
    pages.api.addTab({
      sid: 'm',
      kind: 'md',
      title: 'm',
      icon: '',
      color: '',
      look: () => {
        throw fault;
      },
    });
    const others = process.listeners('unhandledRejection');
    const seen: unknown[] = [];
    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', (e) => void seen.push(e));
    try {
      const redraw = vi.fn();
      pages.look('m', { color: '#8C00FF', icon: 'globe' }, redraw);
      await new Promise((done) => setTimeout(done, 20));
      expect(redraw).toHaveBeenCalledTimes(1);
      expect(seen).toEqual([fault]);
    } finally {
      process.removeAllListeners('unhandledRejection');
      for (const on of others) process.on('unhandledRejection', on);
    }
  });

  it('P34: a press in a page in another part, or the focus that came into it, tells the page; its plugin does not take the focus then', async () => {
    const { panes, told, pages } = setup();
    const focus = vi.fn();
    pages.api.addTab({ sid: 'm', kind: 'md', title: 'm', icon: '', color: '', focus });
    const pane = panes.children[0];
    const at = told.length;
    const seen = (active: string) =>
      pages.seen([{ sid: 'm', pos: 1, on: true, focus: active === 'm', style: {} }], active, 0);
    const later = () => new Promise((r) => setTimeout(r, 0));
    seen('a');
    pane?.fire('mousedown');
    pane?.fire('focusin');
    expect(told.slice(at)).toEqual([
      { what: 'focused', sid: 'm' },
      { what: 'focused', sid: 'm' },
    ]);
    // What was pressed in it keeps the focus: `focusPart` of the legacy page does not call the page's own `focus`.
    seen('m');
    await later();
    expect(focus).not.toHaveBeenCalled();
    // The tab on the screen says nothing more.
    pane?.fire('mousedown');
    expect(told.length).toBe(at + 2);
    // Shown any other way, it gets the focus as before.
    seen('a');
    seen('m');
    await later();
    expect(focus).toHaveBeenCalledTimes(1);
    // Left before its turn came: it does not take the focus from the one on the screen (project-page.js:859).
    seen('a');
    seen('m');
    seen('a');
    await later();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('P28, t199, t304: addButton tells the item without its "+", removeButton takes it out; a press calls the plugin', () => {
    const { told, pages } = setup();
    const click = vi.fn();
    pages.api.addButton('addMarkdownNew', '+ New .md document', click, { icon: 'file', color: '#20A98C' });
    pages.api.addButton('addPrompts', 'Prompts', () => undefined);
    expect(told).toEqual([
      { what: 'button', id: 'addMarkdownNew', label: 'New .md document', icon: 'file', color: '#20A98C' },
      { what: 'button', id: 'addPrompts', label: 'Prompts', icon: 'plus', color: '#8D91A5' },
    ]);
    pages.pressed('addMarkdownNew');
    expect(click).toHaveBeenCalledTimes(1);
    pages.api.removeButton('addMarkdownNew');
    pages.pressed('addMarkdownNew');
    expect(click).toHaveBeenCalledTimes(1);
    expect(told.at(-1)).toEqual({ what: 'unbutton', id: 'addMarkdownNew' });
  });

  it('P13: when the plugins stop, their pages are taken out of #panes', () => {
    const { panes, pages } = setup();
    pages.api.addTab({ sid: 'm', kind: 'md', title: 'm', icon: '', color: '' });
    pages.dispose();
    expect(panes.children).toHaveLength(0);
  });
});

describe('renderer/next: the page tabs and the plugin items on the project page, request 16 of S7', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  /**
   * The work of `Plugins` itself with one plugin: its tag runs `setup`, and `next` gives the work the arguments of the
   * next draw; what it tells the page goes to `told`. The answer is what reached the window as an error of the code.
   */
  const working = async (
    setup: (host: any) => void,
    use: (next: (more: object) => Promise<void>) => Promise<void>,
    told: { readonly what: string }[] = [],
  ) => {
    const { doc, win } = stubPage();
    const tags: any[] = [];
    Object.assign(doc, {
      currentScript: null,
      createElement: () => ({
        dataset: {},
        classList: { toggle: () => undefined, contains: () => false },
        remove: () => undefined,
      }),
      getElementById: () => null,
      body: { appendChild: (s: any) => void tags.push(s) },
    });
    const url = 'kermach-app://app/plugins/markdown/window.js';
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'plugins:list': () => [{ id: 'markdown', name: 'Markdown', url }],
      'settings:get': () => ({ uiZoom: 100, termFont: 16, plugins: {}, agents: {} }),
    });
    const args = {
      project: PROJECT,
      terminals: [],
      active: '',
      agents: [],
      recent: [],
      pages: [],
      strip: 0,
      focus: 0,
      draws: 0,
      pressed: { id: '', n: 0 },
      closing: { sid: '', n: 0, back: false },
      looking: { sid: '', color: '', icon: '', n: 0 },
      font: 16,
      theme: {},
      cols: 80,
      rows: 24,
      part: null,
    };
    const others = process.listeners('uncaughtException');
    const faults: unknown[] = [];
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', (e) => void faults.push(e));
    const pause = () => new Promise<void>((r) => setTimeout(r, 20));
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const queue = yield* Queue.unbounded<any>();
          yield* Effect.forkScoped(
            Mount.run(Plugins, {
              node: {} as never,
              args: args as never,
              changes: Stream.fromQueue(queue),
              send: (what) => Effect.sync(() => void told.push(what as { readonly what: string })),
            }),
          );
          yield* Effect.promise(async () => {
            await pause();
            const tag = tags.find((s) => s.dataset.plugin === 'markdown');
            (doc as any).currentScript = tag;
            (win as any).kermachPlugin(setup);
            (doc as any).currentScript = null;
            tag.onload();
            await pause();
            let now: object = args;
            await use((more) => {
              now = { ...now, ...more };
              Queue.offerUnsafe(queue, now);
              return pause();
            });
          });
        }).pipe(Effect.scoped, Effect.provide(pageLayer(fake.layer))),
      );
    } finally {
      process.removeAllListeners('uncaughtException');
      for (const on of others) process.on('uncaughtException', on);
    }
    return faults;
  };

  it('P28, §6.1: the action of an item of "+" that throws is an error of the window, and the plugins still hear of each change', async () => {
    const fault = new Error('the item');
    const watch = vi.fn();
    const faults = await working(
      (host) => {
        host.onTerminals(watch);
        host.pages.addButton('addMarkdownNew', '+ New', () => {
          throw fault;
        });
      },
      async (next) => {
        await next({ draws: 1 });
        expect(watch).toHaveBeenCalled();
        await next({ pressed: { id: 'addMarkdownNew', n: 1 } });
        const before = watch.mock.calls.length;
        await next({ draws: 2 });
        expect(watch.mock.calls.length).toBe(before + 1);
      },
    );
    expect(faults).toEqual([fault]);
  });

  it('P18, §6.1: a close of a plugin or a watcher that throws does not end the word to the plugins either', async () => {
    const watch = vi.fn(() => {
      throw new Error('the watcher');
    });
    const close = vi.fn(() => {
      throw new Error('the close');
    });
    const faults = await working(
      (host) => {
        host.onTerminals(watch);
        host.pages.addTab({ ...page('md:1'), close });
      },
      async (next) => {
        await next({ draws: 1 });
        await next({ closing: { sid: 'md:1', n: 1, back: false } });
        expect(close).toHaveBeenCalledTimes(1);
        const before = watch.mock.calls.length;
        await next({ draws: 2 });
        expect(watch.mock.calls.length).toBe(before + 1);
      },
    );
    expect(faults).toEqual([]);
  });

  it('P18: the page hears that the focus may come back only when the plugin has answered the close of a key (project-page.js:1207)', async () => {
    const answers: ((ok: boolean) => void)[] = [];
    const told: { readonly what: string }[] = [];
    const backs = () => told.filter((x) => x.what === 'refocus').length;
    await working(
      (host) => host.pages.addTab({ ...page('md:1'), close: () => new Promise<boolean>((r) => void answers.push(r)) }),
      async (next) => {
        // Ctrl+Shift+W: the question of the plugin is open, and the focus is its own until it is answered.
        await next({ closing: { sid: 'md:1', n: 1, back: true } });
        expect([answers.length, backs()]).toEqual([1, 0]);
        answers[0]?.(false);
        await next({ draws: 1 });
        expect(backs()).toBe(1);
        // The menu and the cross never ask for it.
        await next({ closing: { sid: 'md:1', n: 2, back: false } });
        answers[1]?.(false);
        await next({ draws: 2 });
        expect([answers.length, backs()]).toEqual([2, 1]);
        await next({ closing: { sid: 'md:1', n: 3, back: true } });
        answers[2]?.(true);
        await next({ draws: 3 });
        expect(told.slice(-2).map((x) => x.what)).toEqual(['dropped', 'refocus']);
      },
      told,
    );
  });

  const open = <A,>(
    handlers: Record<string, FakeHandler>,
    use: (page: {
      readonly fake: { readonly calls: readonly { readonly ch: string; readonly args: readonly unknown[] }[] };
      readonly root: TestHost.TestElement;
      readonly byId: (id: string) => TestHost.TestElement | undefined;
      readonly mounts: (name: string) => readonly TestHost.MountRecord[];
      readonly wait: (ms?: number) => Effect.Effect<void>;
    }) => Effect.Effect<A>,
  ) => {
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 16, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'project:info': () => PROJECT,
      'apikey:get': () => PROJECT_WINDOW_ANSWERS['apikey:get']?.(),
      'agents:list': () => [],
      'agents:named': () => [],
      'layout:get': () => null,
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const root = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait();
      return yield* use({
        fake,
        root: root as unknown as TestHost.TestElement,
        byId: (id) => root.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined,
        mounts: (name) => host.mounts().filter((m) => m.mount.name === name),
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const LIST = {
    'term:list': () => ({
      sessions: [
        { sid: 'a', kind: 'claude', title: 'a', color: '', icon: 'bot', alive: true, claudeSessionId: 'c-1' },
        { sid: 'b', kind: 'shell', title: 'b', color: '', icon: 'terminal', alive: true },
      ],
    }),
  };
  const sids = (els: readonly unknown[]) => (els as TestHost.TestElement[]).map((e) => e.attrs['data-sid']);
  /** The attributes of the row of md:1 in the list and of all in it: its colour is in their styles. */
  const pageColour = (root: TestHost.TestElement): string => {
    const attrs = (el: TestHost.TestElement): string =>
      [
        ...Object.values(el.attrs ?? {}),
        ...((el.children ?? []) as TestHost.TestElement[]).map((c) => (c.attrs ? attrs(c) : '')),
      ].join(' ');
    return (root.all(inId('list', Locator.attr('data-sid', 'md:1'))) as TestHost.TestElement[]).map(attrs).join(' ');
  };
  const inId = (id: string, what: Locator.Locator) => Locator.inside(Locator.attr('id', id), what);

  it('P13: a page tab is in the group "Pages" of the list, without a terminal; host.terminals() has it not', async () => {
    await open(LIST, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        const plugins = () => page.mounts('Plugins').at(-1);
        const args = () => plugins()?.mount.args as Record<string, unknown>;
        expect(args()['terminals']).toEqual([
          {
            sid: 'a',
            kind: 'claude',
            title: 'a',
            color: '',
            icon: 'bot',
            alive: true,
            state: '',
            claudeSessionId: 'c-1',
          },
          { sid: 'b', kind: 'shell', title: 'b', color: '', icon: 'terminal', alive: true, state: '' },
        ]);
        expect(args()['strip']).toBe(2);
        plugins()?.answer({
          what: 'page',
          sid: 'md:1',
          kind: 'md',
          title: 'a.md',
          color: '#20A98C',
          icon: 'file',
          pos: 1,
        });
        yield* page.wait();
        plugins()?.answer({ what: 'pageSet', sid: 'md:1', url: 'docs/a.md' });
        yield* page.wait();
        const rows = page.root.all(inId('list', Locator.className('term'))) as TestHost.TestElement[];
        expect(rows.map((r) => [r.attrs['data-sid'], r.attrs['data-g']])).toEqual([
          ['a', 'quiet'],
          ['b', 'quiet'],
          ['md:1', 'pages'],
        ]);
        expect(page.root.all(inId('list', Locator.attr('data-grp', 'pages')))).toHaveLength(1);
        const url = page.root.all(
          inId('list', Locator.and(Locator.className('site'), Locator.attr('data-sid', 'md:1'))),
        )[0];
        expect(url && Locator.textOf(url as never)).toContain('docs/a.md');
        // No pane of a terminal, no Xterm, no buffer of it.
        expect(sids(page.root.all(Locator.testId('project.pane')))).toEqual(['a', 'b']);
        expect(page.mounts('Xterm').map((m) => (m.mount.args as { sid: string }).sid)).not.toContain('md:1');
        const buffer = page.mounts('TermBuffer').at(-1)?.mount.args as { tabs: { sid: string }[] };
        expect(buffer.tabs.map((t) => t.sid)).toEqual(['a', 'b']);
        expect((args()['terminals'] as { sid: string }[]).map((t) => t.sid)).toEqual(['a', 'b']);
        expect(args()['pages']).toEqual([{ sid: 'md:1', pos: 1, on: false, focus: false, style: {} }]);
        expect(args()['strip']).toBe(3);
        // The plugin shows it; the plugin removes it.
        plugins()?.answer({ what: 'show', sid: 'md:1' });
        yield* page.wait();
        expect(args()['active']).toBe('md:1');
        plugins()?.answer({ what: 'dropped', sid: 'md:1' });
        yield* page.wait();
        expect(sids(page.root.all(inId('list', Locator.className('term'))))).toEqual(['a', 'b']);
        expect(args()['active']).not.toBe('md:1');
      }),
    );
  });

  it('P17, t220: a page whose plugin gives `look` has "Colour and icon": the choice is drawn and goes to the plugin once, not to main; "Cancel" sends nothing', async () => {
    await open(LIST, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        const args = () => page.mounts('Plugins').at(-1)?.mount.args as Record<string, unknown>;
        const testIds = (id: string) => page.root.all(Locator.testId(id)) as TestHost.TestElement[];
        const md = () => testIds('project.row').find((r) => r.attrs['data-sid'] === 'md:1');
        const click = (el: TestHost.TestElement | undefined) => {
          if (el) Locator.fire(el, 'click', {});
          return page.wait();
        };
        const red = () => page.root.all(Locator.attr('data-c', '#8C00FF'))[0] as TestHost.TestElement | undefined;
        const ask = Effect.gen(function* () {
          const at = { button: 2, x: 30, y: 40, ctrl: false, meta: false, alt: false, shift: false };
          const el = md();
          if (el) Locator.fire(el, 'contextmenu', at);
          yield* page.wait();
          expect(testIds('menu.item').map((i) => i.attrs['data-id'])).toEqual(['look', 'close']);
          yield* click(testIds('menu.item').find((i) => i.attrs['data-id'] === 'look'));
          expect(testIds('dialog.root').map((d) => Locator.textOf(d))).toEqual([expect.stringContaining('a.md')]);
        });
        page.mounts('Plugins').at(-1)?.answer({
          what: 'page',
          sid: 'md:1',
          kind: 'md',
          title: 'a.md',
          color: '#20A98C',
          icon: 'file',
          pos: 1,
          look: true,
        });
        yield* page.wait();
        const none = { sid: '', color: '', icon: '', n: 0 };
        const before = Number(args()['focus']);
        yield* ask;
        // The title of the tab and no second line: a page has no state (`sub: ''`, project-page.js:1217).
        expect(Locator.textOf(testIds('dialog.root')[0]!)).not.toContain('●');
        expect(red()).toBeDefined();
        yield* click(red());
        yield* click(testIds('dialog.cancel')[0]);
        expect(testIds('dialog.root')).toEqual([]);
        expect([args()['looking'], args()['focus']]).toEqual([none, before + 1]);
        yield* ask;
        yield* click(red());
        yield* click(testIds('dialog.ok')[0]);
        expect(testIds('dialog.root')).toEqual([]);
        expect([args()['looking'], args()['focus']]).toEqual([
          { sid: 'md:1', color: '#8C00FF', icon: 'file', n: 1 },
          before + 2,
        ]);
        expect(pageColour(page.root)).toContain('#8C00FF');
        expect(page.fake.calls.filter((c) => c.ch === 'term:update')).toEqual([]);
      }),
    );
  });

  it('P14, t1961: a page tab at work is `busy` in the list, and is not when the work ends', async () => {
    await open(LIST, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        const plugins = () => page.mounts('Plugins').at(-1);
        const busy = () =>
          (page.root.all(Locator.className('busy')) as TestHost.TestElement[]).map((e) => [
            e.attrs['data-testid'],
            e.attrs['data-sid'],
          ]);
        plugins()?.answer({ what: 'page', sid: 'w:1', kind: 'web', title: 'w', color: '', icon: 'globe', pos: 1 });
        plugins()?.answer({ what: 'pageSet', sid: 'w:1', busy: true });
        yield* page.wait();
        expect(busy()).toEqual([['project.row', 'w:1']]);
        plugins()?.answer({ what: 'pageSet', sid: 'w:1', busy: false });
        yield* page.wait();
        expect(busy()).toEqual([]);
      }),
    );
  });

  it('P28, t199, t1121: the items of the plugins stand in "New tab", "Browser" by itself, the others beside "Another page"; a press reaches the plugin', async () => {
    await open(LIST, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        const plugins = () => page.mounts('Plugins').at(-1);
        plugins()?.answer({ what: 'button', id: 'addMarkdownNew', label: 'New .md', icon: 'file', color: '#20A98C' });
        plugins()?.answer({ what: 'button', id: 'addBrowser', label: 'Browser', icon: 'globe', color: '#2091F6' });
        plugins()?.answer({ what: 'button', id: 'addPrompts', label: 'Prompts', icon: 'plus', color: '#8D91A5' });
        plugins()?.answer({
          what: 'button',
          id: 'addMarkdownNew',
          label: 'New .md document',
          icon: 'file',
          color: '',
          note: 'An empty one',
          sign: 'file-plus',
        });
        yield* page.wait();
        const newTab = page.byId('newTab');
        if (newTab) Locator.fire(newTab, 'click', { clickCount: 1 });
        yield* page.wait();
        const item = (id: string) => page.root.all(Locator.attr('data-id', id))[0] as TestHost.TestElement | undefined;
        const beside = (page.root.all(Locator.className('dlg-menu')) as TestHost.TestElement[])[1];
        expect(beside && Locator.elements(beside as never).flatMap((e) => e.attrs['data-id'] ?? [])).toEqual([
          'addMarkdownNew',
          'addPrompts',
        ]);
        expect(item('addBrowser')).toBeDefined();
        const md = item('addMarkdownNew');
        expect(md && Locator.textOf(md as never)).toBe('New .md documentAn empty one');
        const pages = item('addPages');
        if (pages) Locator.fire(pages, 'click', { pointerType: '' });
        yield* page.wait();
        if (md) Locator.fire(md, 'click', {});
        yield* page.wait();
        expect((plugins()?.mount.args as { pressed?: unknown } | undefined)?.pressed).toEqual({
          id: 'addMarkdownNew',
          n: 1,
        });
        expect(item('addBrowser')).toBeUndefined();
        plugins()?.answer({ what: 'unbutton', id: 'addMarkdownNew' });
        yield* page.wait();
        if (newTab) Locator.fire(page.byId('newTab')!, 'click', { clickCount: 1 });
        yield* page.wait();
        expect(item('addPrompts')).toBeDefined();
        expect(item('addMarkdownNew')).toBeUndefined();
      }),
    );
  });

  it('B12: the button of the strip is there while the plugin has its item "Browser", and a press does what the item does, once', async () => {
    await open(LIST, (page) =>
      Effect.gen(function* () {
        page.mounts('TermArea').at(-1)?.answer({ font: true, cols: 80, rows: 24 });
        yield* page.wait();
        const plugins = () => page.mounts('Plugins').at(-1);
        const hidden = () => page.byId('tbBrowser')?.attrs['hidden'];
        const pressed = () => (plugins()?.mount.args as { pressed?: unknown } | undefined)?.pressed;
        // The item of another plugin does not bring the button.
        plugins()?.answer({ what: 'button', id: 'addPrompts', label: 'Prompts', icon: 'plus', color: '#8D91A5' });
        yield* page.wait();
        expect(hidden()).toBe('');
        plugins()?.answer({ what: 'button', id: 'addBrowser', label: 'Browser', icon: 'globe', color: '#2091F6' });
        yield* page.wait();
        expect(hidden()).toBeUndefined();
        const button = page.byId('tbBrowser');
        if (button) Locator.fire(button, 'click', {});
        yield* page.wait();
        expect(pressed()).toEqual({ id: 'addBrowser', n: 1 });
        // "Browser" turned off in Settings: its item goes, and the button with it.
        plugins()?.answer({ what: 'unbutton', id: 'addBrowser' });
        yield* page.wait();
        expect(hidden()).toBe('');
      }),
    );
  });
});

describe('renderer/next: a page tab in a layout, request 16 of S7', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  it('P34, P35, t398: a page shown in a layout takes the focused part with its place, the file keeps it by kind and address; closed, its part goes back to a terminal', async () => {
    const saved = {
      v: 1,
      kind: 'cols2',
      fr: [0.5],
      parts: [
        { sid: 'a', kind: 'claude', n: 0 },
        { sid: 'b', kind: 'shell', n: 0 },
      ],
      focus: 0,
    };
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 16, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'project:info': () => PROJECT,
      'apikey:get': () => PROJECT_WINDOW_ANSWERS['apikey:get']?.(),
      'agents:list': () => [],
      'agents:named': () => [],
      'layout:get': () => saved,
      'layout:set': () => ({ ok: true }),
      'term:list': () => ({ sessions: [session('a', { color: '' }), session('b', { kind: 'shell', color: '' })] }),
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const root = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      // The write of the layout waits 300 ms after its change.
      const written = Effect.gen(function* () {
        yield* wait(350);
        yield* wait(50);
        return fake.calls.filter((c) => c.ch === 'layout:set').map((c) => c.args[0]);
      });
      yield* wait();
      host
        .mounts()
        .filter((m) => m.mount.name === 'TermArea')
        .at(-1)
        ?.answer({ font: true, cols: 80, rows: 24 });
      yield* wait(50);
      const plugins = () =>
        host
          .mounts()
          .filter((m) => m.mount.name === 'Plugins')
          .at(-1);
      const pages = () => (plugins()?.mount.args as { pages?: unknown } | undefined)?.pages;
      const terms = () =>
        (root.all(Locator.testId('project.pane')) as TestHost.TestElement[]).map((e) => [
          e.attrs['data-sid'],
          (e.attrs['class'] ?? '').split(' ').includes('on'),
        ]);
      plugins()?.answer({ what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '', icon: 'file', pos: 2 });
      yield* wait();
      plugins()?.answer({ what: 'pageSet', sid: 'md:1', url: 'docs/a.md' });
      yield* wait();
      // Out of view: no place, not on.
      expect(pages()).toEqual([{ sid: 'md:1', pos: 2, on: false, focus: false, style: {} }]);
      plugins()?.answer({ what: 'show', sid: 'md:1' });
      yield* wait();
      expect(pages()).toEqual([
        {
          sid: 'md:1',
          pos: 2,
          on: true,
          focus: true,
          style: {
            left: 'calc(0% + 0px)',
            top: 'calc(0% + 0px)',
            width: 'calc(50% - 2 * 0px)',
            height: 'calc(100% - 2 * 0px)',
          },
        },
      ]);
      expect(terms()).toEqual([
        ['a', false],
        ['b', true],
      ]);
      const withPage = { ...saved, parts: [{ sid: 'md:1', kind: 'md', url: 'docs/a.md' }, saved.parts[1]] };
      expect((yield* written).at(-1)).toEqual(withPage);
      // A press in the other part, then in the page (its own work tells it): the focus of the layout goes there and back.
      const b = (root.all(Locator.testId('project.pane')) as TestHost.TestElement[])[1];
      if (b) Locator.fire(b, 'mousedown', { button: 0 } as never);
      yield* wait();
      const active = () => (plugins()?.mount.args as { active?: unknown } | undefined)?.active;
      expect(active()).toBe('b');
      expect((yield* written).at(-1)).toEqual({ ...withPage, focus: 1 });
      plugins()?.answer({ what: 'focused', sid: 'md:1' });
      yield* wait();
      expect(active()).toBe('md:1');
      expect((yield* written).at(-1)).toEqual(withPage);
      plugins()?.answer({ what: 'dropped', sid: 'md:1' });
      yield* wait();
      expect(terms()).toEqual([
        ['a', true],
        ['b', true],
      ]);
      expect((yield* written).at(-1)).toEqual(saved);
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    await Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  });
});
