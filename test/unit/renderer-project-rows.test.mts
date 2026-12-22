// The Plays of the rows of docs/renderer-inventory.md of the project window: each starts from the `Case` of its row
// (renderer/next/src/project/rows.cases.ts) and does what the row says.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { P6, P18, P18Main, P18_TABS, P9, ProjectRowCases } from '../../renderer/next/src/project/rows.cases.ts';
import type { Fake } from '../../renderer/next/src/adapter/fake.ts';
import { rightDom } from './renderer-right-dom.mts';
import { stubPage } from './projects-page.mts';

const { attr, testId, inside, and, textOf } = Locator;
const byId = (id: string) => attr('id', id);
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
afterEach(() => void vi.unstubAllGlobals());

describe('renderer/next: the rows of the project window, played from their cases', () => {
  it('P6: "+ Claude", "+ Codex", "+ Shell" under the list do what the items of the menu do', async () => {
    await played(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(ProjectRowCases.P6);
        yield* wait();
        const adds = all(play.root, inside(byId('sideAdds'), attr('data-for'))).map((b) => b.attrs['data-for']);
        expect(adds).toEqual(['addClaude', 'addCodex', 'addShell']);
        for (const id of ['addClaude', 'addCodex', 'addShell']) {
          yield* play.click(inside(byId('sideAdds'), attr('data-for', id)));
        }
        expect(args(P6.fake, 'term:create').map(([kind]) => kind)).toEqual(['claude', 'codex', 'shell']);
      }),
    );
  });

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
        yield* press(byId('addShell'));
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
        expect(closing()).toEqual({ sid: '', n: 0 });
        expect(all(root, inside(byId('tabs'), Locator.className('tab')))[1]?.attrs['data-sid']).toBe('md:1');
        yield* cross('md:1');
        expect(questions()).toEqual([]);
        expect(closing()).toEqual({ sid: 'md:1', n: 1 });
        // The plugin keeps it (it has not dropped it): the tab is still there; its menu, then "Close tab".
        yield* menu('md:1');
        expect(items()).toEqual(['close']);
        yield* press(and(testId('menu.item'), attr('data-id', 'close')));
        expect(closing()).toEqual({ sid: 'md:1', n: 2 });
        expect(sids()).toContain('md:1');
        plugins().answer({ what: 'dropped', sid: 'md:1' });
        yield* wait();
        expect(sids()).not.toContain('md:1');
        expect(closed()).toHaveLength(before);
      }),
    );
  });

  /** A Play of P9 from its case, over the rows of the plugins: what a test reads of the panel and does on it. */
  const panel = (use: (p: Strip) => Effect.Effect<void, any, any>) => {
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
        const play = yield* HtmlPlay.fromCase(ProjectRowCases.P9);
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
    await panel((p) =>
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

  it('P9: "..." has the other rows of the plugins; "Expand" widens the panel and back', async () => {
    await panel((p) =>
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
    await panel((p) =>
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
    await panel((p) =>
      Effect.gen(function* () {
        const { dom, root, sync, rtab, act, on, attrOf, press } = p;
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
});
