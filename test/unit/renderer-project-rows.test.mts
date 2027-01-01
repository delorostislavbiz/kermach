// The Plays of the rows of docs/renderer-inventory.md of the project window: each starts from the `Case` of its row
// (renderer/next/src/project/rows.cases.ts) and does what the row says.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import {
  L7,
  P10,
  P12,
  P12_AT,
  P39,
  P39Main,
  P6,
  P18,
  P18Main,
  P18_TABS,
  ProjectRowCases,
} from '../../renderer/next/src/project/rows.cases.ts';
import type { Fake } from '../../renderer/next/src/adapter/fake.ts';
import { BottomLine } from '../../renderer/next/src/project/bottom.ts';
import { rightDom } from './renderer-right-dom.mts';
import { stubPage } from './projects-page.mts';

const { attr, testId, inside, and, textOf } = Locator;
const byId = (id: string) => attr('id', id);
const hostTree = (n: TestHost.TestNode): unknown =>
  n._tag === 'Text' ? n.text : { tag: n.tag, attrs: { ...n.attrs }, kids: n.children.map(hostTree) };
const wait = (ms = 20) =>
  Effect.gen(function* () {
    yield* Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
    yield* TestHost.settle;
  });
const args = (fake: Fake, ch: string) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args);
type Root = { readonly all: (l: Locator.Locator) => readonly unknown[] };
const all = (root: Root, l: Locator.Locator) => root.all(l) as readonly TestHost.TestElement[];

const played = <E,>(effect: Effect.Effect<void, E, any>) =>
  Effect.runPromise(
    effect.pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer())),
    ) as Effect.Effect<void, E>,
  );

/** What a Play of P18 has of its page. */
type Closing = {
  readonly fake: Fake;
  readonly root: Root;
  readonly closed: () => readonly unknown[];
  readonly panes: () => readonly string[];
  readonly sids: () => readonly (string | undefined)[];
  readonly questions: () => readonly string[];
  readonly items: () => readonly (string | undefined)[];
  readonly given: (sid: string) => Effect.Effect<{ focus: number; notice: string }, never, TestHost.TestHost>;
  readonly row: (sid: string) => Locator.Locator;
  readonly cross: (sid: string) => Effect.Effect<void, any, any>;
  readonly menu: (sid: string) => Effect.Effect<void, any, any>;
  readonly press: (l: Locator.Locator) => Effect.Effect<void, any, any>;
};

/** What a Play of P9 has of its page. */
type Strip = {
  readonly dom: ReturnType<typeof rightDom>;
  readonly root: Root;
  readonly sync: Effect.Effect<void, any, any>;
  readonly rtab: (op: string) => Locator.Locator;
  readonly act: (name: string) => Locator.Locator;
  readonly tabs: () => ReadonlyArray<{ op: string | undefined; text: string; on: boolean; title: string | undefined }>;
  readonly on: () => ReadonlyArray<string | undefined>;
  readonly attrOf: (id: string, name: string) => string | undefined;
  readonly press: (l: Locator.Locator) => Effect.Effect<void, any, any>;
};

beforeEach(() => {
  stubPage();
  P18Main.sessions = P18_TABS;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('renderer/next: the rows of the project window, played from their cases', () => {
  /** A Play of P18 from its case: what a test reads of the page and does on it. */
  const closing = (use: (p: Closing) => Effect.Effect<void, any, any>) => {
    // The case has one fake bridge: each Play starts with no calls on it.
    P18.fake.calls.length = 0;
    return played(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ProjectRowCases.P18);
        yield* wait();
        const fake = P18.fake;
        const root = play.root;
        const closed = () => args(fake, 'term:close').map(([sid]) => sid);
        const panes = () =>
          all(root, testId('project.pane')).map((p) => {
            const sid = p.attrs['data-sid'] ?? '';
            return (p.attrs['class'] ?? '').split(' ').includes('on') ? `${sid}*` : sid;
          });
        const sids = () => all(root, testId('project.row')).map((r) => r.attrs['data-sid']);
        const questions = () => all(root, testId('dialog.root')).map((d) => textOf(d as never));
        const items = () => all(root, testId('menu.item')).map((i) => i.attrs['data-id']);
        const given = (sid: string) =>
          Effect.gen(function* () {
            const { host } = yield* TestHost.TestHost;
            return host
              .mounts()
              .filter((m) => m.mount.name === 'Xterm' && (m.mount.args as { sid: string }).sid === sid)
              .at(-1)?.mount.args as { focus: number; notice: string };
          });
        const row = (sid: string) => and(testId('project.row'), attr('data-sid', sid));
        const cross = (sid: string) => play.click(inside(row(sid), testId('project.tab-close')));
        const menu = (sid: string) =>
          Effect.gen(function* () {
            yield* play.fire(row(sid), 'contextmenu', {
              button: 2,
              x: 30,
              y: 40,
              ctrl: false,
              meta: false,
              alt: false,
              shift: false,
            });
          });
        const press = (l: Locator.Locator) => play.click(l);

        yield* use({ fake, root, closed, panes, sids, questions, items, given, row, cross, menu, press });
      }),
    );
  };

  it('P18: a shell closes without a question, from its menu, and the next tab is shown', async () => {
    await closing((p) =>
      Effect.gen(function* () {
        const { closed, panes, questions, menu, press } = p;
        // A shell: from its menu, without a question; the next tab is shown.
        yield* menu('shell');
        yield* press(and(testId('menu.item'), attr('data-id', 'close')));
        expect(questions()).toEqual([]);
        expect(closed()).toEqual(['shell']);
        expect(panes()[0]).toBe('claude*');
      }),
    );
  });

  it('P18: a live agent asks first; "Cancel" keeps the tab; only Claude has the note about its history', async () => {
    await closing((p) =>
      Effect.gen(function* () {
        const { closed, panes, sids, questions, row, cross, press } = p;
        // A live Claude asks; the note that the conversation stays; "Cancel" keeps it, "Close" closes it.
        yield* press(row('claude'));
        const before = panes();
        expect(before).toContain('claude*');
        yield* cross('claude');
        expect(questions()[0]).toContain('Close terminal');
        expect(questions()[0]).toContain('Close “Fix”? Claude is still running and will stop.');
        expect(questions()[0]).toContain('The conversation stays in Claude Code history (claude --resume).');
        yield* press(testId('dialog.cancel'));
        expect(closed()).toEqual([]);
        expect(panes()).toEqual(before);
        yield* cross('claude');
        yield* press(testId('dialog.ok'));
        expect(closed()).toEqual(['claude']);
        expect(sids()).not.toContain('claude');
        expect(panes()).toContain('shell*');
      }),
    );
  });

  it('P18: a live Codex, credits tab or plugin agent asks too, without the note of Claude', async () => {
    await closing((p) =>
      Effect.gen(function* () {
        const { closed, sids, questions, cross, press } = p;
        for (const [sid, words] of [
          ['codex', 'Close “Review”? Codex is still running and will stop.'],
          ['credits', 'Close “On credits”? On credits is still running and will stop.'],
          ['agent', 'Close “Tester”? Tester is still running and will stop.'],
        ] as const) {
          yield* cross(sid);
          expect(questions()[0], sid).toContain(words);
          expect(questions()[0], sid).not.toContain('claude --resume');
          yield* press(testId('dialog.cancel'));
          expect(sids()).toContain(sid);
          yield* cross(sid);
          yield* press(testId('dialog.ok'));
          expect(closed().at(-1)).toBe(sid);
          expect(sids()).not.toContain(sid);
        }
      }),
    );
  });

  it('P18: an ended agent closes unasked and unshown; until main answers, nothing brings a tab back; a refusal keeps it', async () => {
    await closing((p) =>
      Effect.gen(function* () {
        const { fake, root, closed, panes, sids, questions, given, row, cross, menu, press } = p;
        // An agent that has ended is not asked about. The cross neither shows the tab nor takes the focus.
        yield* press(row('last'));
        const shown = 'last';
        const focus = (yield* given(shown)).focus;
        const before = panes();
        yield* cross('dead');
        expect(questions()).toEqual([]);
        expect(closed().at(-1)).toBe('dead');
        expect((yield* given(shown)).focus).toBe(focus);
        expect(panes()).toEqual(before.filter((p) => p !== 'dead'));
        expect(args(fake, 'term:show')).toEqual([]);
        // The cross of a live shell: no question either.
        yield* cross('shell');
        expect(questions()).toEqual([]);
        expect(closed()).toEqual(['dead', 'shell']);
        expect((yield* given(shown)).focus).toBe(focus);
        expect(panes()).toEqual(before.filter((p) => p !== 'dead' && p !== 'shell'));
        expect(args(fake, 'term:show')).toEqual([]);

        // Until main answers the close, a list and the end of the program do not bring the tab back; a refusal keeps it,
        // with the words.
        yield* menu('slow');
        // Not a Play step: it would wait for the close, and main holds its answer here.
        const item = all(root, and(testId('menu.item'), attr('data-id', 'close')))[0]!;
        Locator.fire(item, 'click', {});
        yield* wait();
        expect(closed().at(-1)).toBe('slow');
        const left = P18_TABS.filter((t) => t.sid !== 'dead' && t.sid !== 'shell');
        const titleOfSlow = () => all(root, row('slow')).map((r) => textOf(r as never));
        P18Main.sessions = left.map((t) => (t.sid === 'slow' ? { ...t, title: 'new' } : t));
        fake.fire('term:changed');
        fake.fire('term:exit', 'slow', 0, '');
        yield* wait(300);
        expect(sids()).toEqual(left.map((t) => t.sid));
        expect(titleOfSlow()).toEqual([expect.stringContaining('Slow')]);
        expect((yield* given('slow')).notice).toBe('');
        P18Main.held({ error: 'no link to the daemon' });
        yield* wait();
        expect((yield* given('slow')).notice).toBe('no link to the daemon');
        expect(panes()).toEqual(before.filter((p) => p !== 'dead' && p !== 'shell'));
        fake.fire('term:changed');
        yield* wait(300);
        expect(titleOfSlow()).toEqual([expect.stringContaining('new')]);
      }),
    );
  });

  it('P18, t220: an "Error" tab only leaves the page; a tab of a site or a plugin is asked of its plugin, which may refuse', async () => {
    await closing((p) =>
      Effect.gen(function* () {
        const { root, closed, sids, questions, items, cross, menu, press } = p;
        // An "Error" tab only leaves the page: main is not asked.
        const before = closed().length;
        yield* press(byId('newTab'));
        yield* press(attr('data-id', 'addShell'));
        const error = sids().find((sid) => sid?.startsWith('-'))!;
        expect(error).toBeDefined();
        yield* cross(error);
        expect(questions()).toEqual([]);
        expect(sids()).not.toContain(error);
        expect(closed()).toHaveLength(before);

        // A tab of a site or a plugin: no question, its plugin is asked, not main; the plugin may refuse.
        const { host } = yield* TestHost.TestHost;
        const plugins = () =>
          host
            .mounts()
            .filter((m) => m.mount.name === 'Plugins')
            .at(-1)!;
        const closing = () => (plugins().mount.args as { closing?: unknown }).closing;
        plugins().answer({ what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '', icon: 'file', pos: 1 });
        yield* wait();
        expect(closing()).toEqual({ sid: '', n: 0, back: false });
        expect(sids().filter((sid) => sid === 'md:1')).toHaveLength(1);
        expect((plugins().mount.args as { pages: unknown }).pages).toEqual([
          expect.objectContaining({ sid: 'md:1', pos: 1 }),
        ]);
        yield* cross('md:1');
        expect(questions()).toEqual([]);
        expect(closing()).toEqual({ sid: 'md:1', n: 1, back: false });
        // The plugin keeps it (it has not dropped it): the tab is still there; its menu, then "Close tab".
        yield* menu('md:1');
        expect(items()).toEqual(['close']);
        yield* press(and(testId('menu.item'), attr('data-id', 'close')));
        expect(closing()).toEqual({ sid: 'md:1', n: 2, back: false });
        expect(sids()).toContain('md:1');
        plugins().answer({ what: 'dropped', sid: 'md:1' });
        yield* wait();
        expect(sids()).not.toContain('md:1');
        expect(closed()).toHaveLength(before);
      }),
    );
  });

  /** A Play of P9 from its case, over the rows of the plugins: what a test reads of the panel and does on it. */
  const panel = (from: typeof ProjectRowCases.P9) => (use: (p: Strip) => Effect.Effect<void, any, any>) => {
    const dom = rightDom([
      ['plugin-tasks', 'Tasks'],
      ['plugin-roadmap', 'Roadmap'],
      ['plugin-files', 'Files'],
      ['plugin-history', 'History'],
      ['plugin-git', 'main · 3'],
      ['plugin-mail', 'Mail'],
    ]);
    return played(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(from);
        const root = play.root;
        const sync = yield* dom.run(root);
        const rtab = (op: string) => inside(byId('rtabs'), attr('data-op', op));
        const act = (name: string) => inside(byId('rtabs'), attr('data-act', name));
        const tabs = () =>
          all(root, inside(byId('rtabs'), attr('data-op'))).map((t) => ({
            op: t.attrs['data-op'],
            text: textOf(t as never),
            on: (t.attrs['class'] ?? '').split(' ').includes('on'),
            title: t.attrs['title'],
          }));
        const on = () => tabs().flatMap((t) => (t.on ? [t.op] : []));
        const attrOf = (id: string, name: string) => all(root, byId(id))[0]?.attrs[name];
        const press = (l: Locator.Locator) =>
          Effect.gen(function* () {
            yield* play.click(l);
            yield* sync;
          });

        yield* use({ dom, root, sync, rtab, act, tabs, on, attrOf, press });
      }),
    );
  };

  it('P9: closed, the button "Panel" opens it; its tabs, one panel at a time', async () => {
    await panel(ProjectRowCases.P9)((p) =>
      Effect.gen(function* () {
        const { dom, root, rtab, tabs, on, attrOf, press } = p;
        // Closed: no strip, and the button "Panel" above the terminal; it opens the first panel.
        expect(attrOf('rtabs', 'hidden')).toBe('');
        expect(all(root, byId('rightShow'))[0]?.attrs['hidden']).toBeUndefined();
        yield* press(byId('rightShow'));
        expect(dom.open()).toEqual(['plugin-roadmap-panel']);
        expect(attrOf('rtabs', 'hidden')).toBeUndefined();
        expect(tabs().map((t) => [t.op, t.text])).toEqual([
          ['plugin-roadmap', 'Roadmap'],
          ['plugin-files', 'Files'],
          ['plugin-history', 'History'],
          ['plugin-git', 'Git'],
        ]);
        expect(on()).toEqual(['plugin-roadmap']);

        // One panel at a time, and each tab presses the row of its plugin.
        for (const op of ['plugin-files', 'plugin-history', 'plugin-git', 'plugin-files']) {
          yield* press(rtab(op));
          expect(dom.open(), op).toEqual([`${op}-panel`]);
          expect(on(), op).toEqual([op]);
          expect(dom.pressed.at(-1)).toBe(op);
        }
      }),
    );
  });

  it('P9: a panel that stands in a tab of the middle is not what the button "Panel" opens (divergence: D-117)', async () => {
    await panel(ProjectRowCases.P9)((p) =>
      Effect.gen(function* () {
        const { dom, on, act, rtab, press } = p;
        // Roadmap in the whole window, the right panel closed: its row would only show that tab.
        dom.toTab('plugin-roadmap');
        yield* press(byId('rightShow'));
        expect(dom.open()).toEqual(['plugin-files-panel']);
        expect(on()).toEqual(['plugin-files']);
        // The last panel is opened again, and not the first one.
        yield* press(rtab('plugin-git'));
        yield* press(act('close'));
        expect(dom.open()).toEqual([]);
        yield* press(byId('rightShow'));
        expect(dom.open()).toEqual(['plugin-git-panel']);
        // With each of them in a tab there is nothing to open here: the button shows the tab of the last one.
        yield* press(act('close'));
        for (const op of ['plugin-files', 'plugin-history', 'plugin-git']) dom.toTab(op);
        dom.pressed.length = 0;
        yield* press(byId('rightShow'));
        expect(dom.pressed).toEqual(['plugin-git']);
        expect(dom.open()).toEqual([]);
      }),
    );
  });

  it('N7: "..." has the other rows of the plugins, and an item presses its row', async () => {
    await panel(ProjectRowCases.N7)((p) =>
      Effect.gen(function* () {
        const { dom, root, act, press } = p;
        yield* press(byId('rightShow'));
        // "..." has the other rows of the plugins (not those of the header); its item presses the row.
        yield* press(act('more'));
        expect(all(root, testId('menu.item')).map((i) => [i.attrs['data-id'], textOf(i as never)])).toEqual([
          ['plugin-mail', 'Mail'],
        ]);
        yield* press(testId('menu.item'));
        expect(dom.pressed.at(-1)).toBe('plugin-mail');
        expect(all(root, testId('menu.item'))).toEqual([]);
        // The panel on the screen stays.
        expect(dom.open()).toEqual(['plugin-roadmap-panel']);
      }),
    );
  });

  // divergence: D-090
  it('N7: "..." has the lines that the plugins of a person put at the bottom of the left panel (`show`, place `side`)', async () => {
    await panel(ProjectRowCases.N7)((p) =>
      Effect.gen(function* () {
        const { dom, root, sync, act, press } = p;
        const items = () => all(root, testId('menu.item'));
        const words = () => items().map((i) => textOf(i as never));
        // The same key of two plugins: two lines, and each item presses its own.
        dom.line('one', 'k', 'Deploy');
        dom.line('two', 'k', '<b>3 errors</b>');
        yield* press(byId('rightShow'));
        yield* press(act('more'));
        expect(words()).toEqual(['Mail', 'Deploy', '<b>3 errors</b>']);
        yield* press(attr('data-id', items()[2]!.attrs['data-id']));
        expect(dom.pressed.at(-1)).toBe('two k');
        expect(items()).toEqual([]);
        yield* press(act('more'));
        yield* press(attr('data-id', items()[1]!.attrs['data-id']));
        expect(dom.pressed.at(-1)).toBe('one k');

        // The menu that is open follows the lines; a text longer than the window is cut.
        yield* press(act('more'));
        dom.line('one', 'k', 'x'.repeat(500));
        dom.line('two', 'k', '');
        yield* sync;
        expect(words()).toEqual(['Mail', `${'x'.repeat(79)}…`]);
      }),
    );
  });

  it('N7: Esc in the menu "..." gives the focus back to the terminal, a press outside leaves it (project-page.js:2145)', async () => {
    await panel(ProjectRowCases.N7)((p) =>
      Effect.gen(function* () {
        const { root, act, press } = p;
        const { host } = yield* TestHost.TestHost;
        const last = (name: string) =>
          host
            .mounts()
            .filter((m) => m.mount.name === name)
            .at(-1)!;
        const focus = () => (last('Xterm').mount.args as { focus: number }).focus;
        yield* press(byId('rightShow'));
        const before = focus();
        yield* press(act('more'));
        Locator.fire(all(root, Locator.className('dlg-menu-back'))[0]!, 'mousedown', { button: 0 });
        yield* wait();
        expect(all(root, testId('menu.item'))).toEqual([]);
        expect(focus()).toBe(before);
        yield* press(act('more'));
        last('Surface').answer('esc');
        yield* wait();
        expect(all(root, testId('menu.item'))).toEqual([]);
        expect(focus()).toBe(before + 1);
      }),
    );
  });

  it('P9: "Expand" widens the panel and back', async () => {
    await panel(ProjectRowCases.P9)((p) =>
      Effect.gen(function* () {
        const { dom, root, act, press } = p;
        yield* press(byId('rightShow'));
        // "Expand" puts the class rwide on <html>, and again takes it off.
        yield* press(act('wide'));
        expect(dom.html.contains('rwide')).toBe(true);
        expect(all(root, act('wide'))[0]?.attrs['title']).toBe('Collapse the panel');
        yield* press(act('wide'));
        expect(dom.html.contains('rwide')).toBe(false);
        expect(all(root, act('wide'))[0]?.attrs['title']).toBe('Expand');
      }),
    );
  });

  it('P9: the strip squeezes by the padding and then the ellipsis, measured again on a new room, look, font and theme', async () => {
    await panel(ProjectRowCases.P9)((p) =>
      Effect.gen(function* () {
        const { dom, sync, tabs, attrOf, press } = p;
        yield* press(byId('rightShow'));
        // The squeeze: none while there is room, then the padding, then the ellipsis with the caption as the tooltip.
        const step = () => [attrOf('rtabs', 'class') ?? '', tabs()[0]?.title];
        expect(step()).toEqual(['', undefined]);
        dom.size.room = 440;
        dom.resized();
        yield* sync;
        expect(step()).toEqual(['rt-pad', undefined]);
        dom.size.room = 300;
        dom.resized();
        yield* sync;
        expect(step()).toEqual(['rt-pad rt-ell', 'Roadmap']);
        dom.size.room = 600;
        dom.resized();
        yield* sync;
        expect(step()).toEqual(['', undefined]);
        // Measured again when the look changes, and when a font has loaded: the captions are wider at the same place.
        dom.size.tab = 140;
        dom.look('kermach');
        yield* sync;
        expect(step()[0]).toBe('rt-pad');
        dom.size.tab = 160;
        dom.fontsLoaded();
        yield* sync;
        expect(step()).toEqual(['rt-pad rt-ell', 'Roadmap']);
        dom.size.tab = 100;
        dom.fontsLoaded();
        yield* sync;
        expect(step()).toEqual(['', undefined]);
        // Another theme of the same look may bring another font.
        dom.size.tab = 160;
        dom.themeChanged();
        yield* sync;
        expect(step()).toEqual(['rt-pad rt-ell', 'Roadmap']);
      }),
    );
  });

  it('P9: "N waiting" is copied to the History tab and, after "Close", to the button "Panel", which opens the last panel', async () => {
    await panel(ProjectRowCases.P9)((p) =>
      Effect.gen(function* () {
        const { dom, root, sync, rtab, act, attrOf, press } = p;
        yield* press(byId('rightShow'));
        yield* press(rtab('plugin-files'));
        // "N waiting" of the row of History is copied to the History tab; a press on the copy is a press on the icon.
        const badge = (where: string) => all(root, inside(byId(where), Locator.className('wn')));
        dom.badge.textContent = '2';
        dom.badge.title = '2 waiting';
        dom.rowsChanged();
        yield* sync;
        expect(badge('rtabs').map((b) => [textOf(b as never), b.attrs['title']])).toEqual([['2', '2 waiting']]);
        yield* press(inside(byId('rtabs'), Locator.className('wn')));
        expect(dom.pressed.at(-1)).toBe('badge');

        // "Close": the panel goes, "rwide" with it; the copy of the icon is on the button "Panel".
        yield* press(act('wide'));
        yield* press(act('close'));
        expect(dom.open()).toEqual([]);
        expect(dom.html.contains('rwide')).toBe(false);
        expect(attrOf('rtabs', 'hidden')).toBe('');
        expect(badge('rightShow').map((b) => textOf(b as never))).toEqual(['2']);
        dom.pressed.length = 0;
        yield* press(inside(byId('rightShow'), Locator.className('wn')));
        expect(dom.pressed).toEqual(['badge']);
        // The button "Panel" opens the last panel.
        yield* press(byId('rightShow'));
        expect(dom.open()).toEqual(['plugin-files-panel']);
      }),
    );
  });

  it('P10: the edge of the panel is dragged; the width is written when the drag ends; a narrow window shrinks it', async () => {
    await panel(ProjectRowCases.P10)((p) =>
      Effect.gen(function* () {
        const { dom, sync, press } = p;
        const written = () => args(P10.fake, 'prefs:set').map(([patch]) => patch);
        yield* press(byId('rightShow'));
        // The default is by the look, and it is not written: a press on the edge without a move writes nothing.
        expect(dom.width()).toBe('350px');
        dom.look('kermach');
        dom.resized();
        yield* sync;
        expect(dom.width()).toBe('380px');
        dom.size.room = 380;
        dom.edge.down(1000);
        dom.edge.up(1000);
        yield* sync;
        expect(written()).toEqual([]);
        // The edge goes 100 px to the left: the panel is 100 px wider, and only its end writes.
        dom.edge.down(1000);
        dom.edge.move(900);
        yield* sync;
        expect(dom.width()).toBe('480px');
        expect(written()).toEqual([]);
        dom.edge.up(900);
        yield* sync;
        expect(written()).toEqual([{ rightWidth: 480 }]);
        // A window too narrow for it: the panel shrinks so that the tab keeps 400 px; a wide one has 480 again.
        dom.size.main = 800;
        dom.resized();
        yield* sync;
        expect(dom.width()).toBe('400px');
        // The gaps around the middle and the right panel are nobody's room: the tab keeps its 400 px beside them too.
        dom.frame.margins = { center: [8, 8], right: [0, 8] };
        dom.resized();
        yield* sync;
        expect(dom.width()).toBe('376px');
        dom.frame.border = 1;
        dom.resized();
        yield* sync;
        expect(dom.width()).toBe('374px');
        dom.frame.border = 0;
        dom.size.main = 1400;
        dom.resized();
        yield* sync;
        expect(dom.width()).toBe('480px');
        expect(written()).toEqual([{ rightWidth: 480 }]);
        // The strip lies inside the border of the panel, whose left upper corner is at 700, 40.
        expect(dom.strip()).toEqual(['700px', '40px', '380px']);
        dom.frame.border = 1;
        dom.resized();
        expect(dom.strip()).toEqual(['701px', '41px', '378px']);
      }),
    );
  });

  it('L7: the width main keeps is on the panel, is not written back, and follows another window', async () => {
    await panel(ProjectRowCases.L7)((p) =>
      Effect.gen(function* () {
        const { dom, sync, press } = p;
        yield* press(byId('rightShow'));
        expect(dom.width()).toBe('500px');
        L7.fake.fire('prefs:changed', { imported: true, sideOff: {}, grpOff: {}, rightWidth: 420 });
        yield* wait();
        yield* sync;
        expect(dom.width()).toBe('420px');
        expect(args(L7.fake, 'prefs:set')).toEqual([]);
      }),
    );
  });

  it('P12: the bottom line says who needs you only without the list; the cache countdown goes on every 15 s', async () => {
    let now = Date.parse(P12_AT) + 10 * 60000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const timers: Array<{ every: number; tick: () => void }> = [];
    const real = globalThis.setInterval;
    vi.stubGlobal('setInterval', (tick: () => void, every: number) => {
      if (every !== 15000) return real(tick, every);
      timers.push({ every, tick });
      return 0;
    });
    const item = (id = '') => ({
      id,
      hidden: false,
      textContent: '' as string,
      title: '',
      dataset: {} as Record<string, string>,
      setAttribute: () => {},
      lastElementChild: { textContent: '' },
      onclick: null as (() => void) | null,
    });
    class Watch {
      observe() {}
      disconnect() {}
    }
    const children: Array<ReturnType<typeof item> & { getClientRects?: () => never[] }> = [];
    const line = Object.assign(item('bottom'), {
      children,
      prepend: (c: ReturnType<typeof item>) => void children.unshift(c),
      append: (c: ReturnType<typeof item>) => void children.push(c),
      // What bottom-parts.ts asks of the page: here nothing is measured, the live check of the parts does that.
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
      getBoundingClientRect: () => ({ right: 0 }),
      getClientRects: () => [],
      ownerDocument: {
        createElement: () => Object.assign(item(), { remove: () => {} }),
        body: { append: () => {} },
        defaultView: {
          addEventListener: () => {},
          removeEventListener: () => {},
          clearTimeout: () => {},
          getComputedStyle: () => ({ paddingRight: '12px' }),
          MutationObserver: Watch,
          ResizeObserver: Watch,
        },
      },
    });
    const waiting = new Set<string>();
    const toldPage: string[] = [];
    Object.assign(globalThis.document, {
      createElement: () => Object.assign(item(), { getClientRects: () => [] }),
      body: { classList: { toggle: (c: string, on: boolean) => (on ? waiting.add(c) : waiting.delete(c)) } },
    });
    await played(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ProjectRowCases.P12);
        yield* wait();
        const { host } = yield* TestHost.TestHost;
        const args = () =>
          host
            .mounts()
            .filter((m) => m.mount.name === 'BottomLine')
            .at(-1)!.mount.args as any;
        const given = args();
        // One of the tabs waits: the list says it, so the line does not.
        expect(given).toMatchObject({ need: '', needHint: '', waiting: true, drawn: true });
        const side = (off: boolean) =>
          P12.fake.fire('prefs:changed', { imported: true, sideOff: off ? { 'C:/project': true } : {} });
        side(true);
        yield* wait(50);
        expect(args()).toMatchObject({
          need: '1 waiting for you',
          needHint: '1 tab is waiting for you. A press shows the list of the tabs.',
          waiting: true,
        });
        side(false);
        yield* wait(50);
        expect(args().need).toBe('');
        expect(given.tab).toEqual({
          kind: 'claude',
          runs: '',
          alive: true,
          state: 'done',
          stateAt: P12_AT,
          warmSentAt: 0,
        });
        expect(given.words).toMatchObject({ left: 'cache ≈ {n} min', gone: 'cache reset' });
        expect(all(play.root, byId('bottom'))[0]?.attrs['hidden']).toBeUndefined();
        // The body of the mount, over a made-up line.
        yield* Effect.forkScoped(
          Mount.run(BottomLine, {
            node: line as never,
            args: { ...given, need: '1 waiting for you' },
            changes: Stream.never,
            send: (told) => Effect.sync(() => void toldPage.push(String(told))),
          }),
        );
        yield* wait();
        const cache = () => children.find((c) => c.id === 'cacheLeft')?.textContent;
        expect(children.map((c) => [c.id, c.textContent])).toEqual([
          ['needYou', ''],
          ['cacheLeft', 'cache ≈ 50 min'],
        ]);
        expect(children[0]?.lastElementChild.textContent).toBe('1 waiting for you');
        children[0]?.onclick?.();
        yield* wait();
        expect(toldPage).toEqual(['list']);
        expect([...waiting]).toEqual(['waiting']);
        expect(timers.map((x) => x.every)).toEqual([15000]);
        now += 60000;
        expect(cache()).toBe('cache ≈ 50 min');
        timers[0]!.tick();
        expect(cache()).toBe('cache ≈ 49 min');
      }),
    );
  });

  it('P39: new words, a new font, a new scheme and new own icons are drawn without a reload', async () => {
    P39Main.first = { look: null, dict: null, tabIcons: [], prefs: { imported: true } };
    await played(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ProjectRowCases.P39);
        yield* wait();
        const root = play.root;
        const text = (id: string) =>
          all(root, byId(id))
            .map((e) => textOf(e as never))
            .join('');
        const tree = (l: Locator.Locator) => JSON.stringify(all(root, l).map((e) => hostTree(e as never)));
        const row = and(testId('project.row'), attr('data-sid', 'claude'));
        const font = Effect.gen(function* () {
          const { host } = yield* TestHost.TestHost;
          return (
            host
              .mounts()
              .filter((m) => m.mount.name === 'Xterm')
              .at(-1)?.mount.args as { font: number }
          ).font;
        });
        const changed = (first: Record<string, unknown>, termFont = 17) =>
          Effect.gen(function* () {
            P39Main.first = { ...P39Main.first, ...first };
            P39.fake.fire('settings:changed', { uiZoom: 100, termFont, plugins: {}, agents: {} });
            yield* wait(50);
          });
        const head = () => [text('layoutBtn'), text('curTab')];
        expect(head()).toEqual(['Layout: single', 'FixWaits for your answer']);
        expect(yield* font).toBe(17);
        const before = tree(row);
        expect(before).not.toContain('#ff0000');

        // The language: the words drawn by the page.
        yield* changed({
          dict: {
            lang: 'uk',
            dict: {
              'layout.title': 'Розкладка',
              'layout.one': 'Одна',
              'common.close': 'Закрити',
              'page.rowWaits': 'Чекає на вашу відповідь',
            },
          },
        });
        expect(head()).toEqual(['Розкладка: одна', 'FixЧекає на вашу відповідь']);
        expect(all(root, byId('close'))[0]?.attrs['title']).toBe('Закрити');
        // The settings: the font of the terminals.
        yield* changed({}, 21);
        expect(yield* font).toBe(21);
        // The theme: the state word and the cross of the tab.
        yield* changed({
          look: { id: 'x', kind: 'dark', ui: 'old', window: { warn: '#ff0000', muted: '#00ff00' }, terminal: null },
        });
        expect(tree(row)).toContain('#ff0000');
        expect(tree(row)).toContain('#00ff00');
        // The own icons: the tabs are drawn again with them.
        expect(tree(row)).not.toContain('0 0 9 9');
        P39.fake.fire('tabIcons:changed', [
          { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4"/>' },
        ]);
        yield* wait(50);
        expect(tree(row)).toContain('0 0 9 9');
      }),
    );
  });
});
