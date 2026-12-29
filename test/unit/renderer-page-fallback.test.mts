// A view that throws (#262, docs/answers-05-s7.md §4): the root of a new page shows the text of its fallback and writes
// the cause in the journal once (shared/failed.ts `pageFallback`, which mount.ts gives each page); a failed part of the
// project window shows its own text in its place, the rest of the window stays, and the journal has the line.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { guarded, pageFallback } from '../../renderer/next/src/shared/failed.ts';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { ROOT } from './legacy-page.mts';
import { stubPage } from './projects-page.mts';

const SIZE = { cols: 120, rows: 40 };
const lines = (fake: ReturnType<typeof makeFake>) =>
  fake.calls.filter((c) => c.ch === 'term:log').map((c) => String(c.args[0]));

describe('renderer/next: a view that throws (#262)', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = (handlers: Record<string, FakeHandler>, root: boolean) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'layout:get': () => null,
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const fallback = yield* pageFallback('Project');
      const page = yield* TestHost.mount(ProjectFrame, {}, root ? { fallback } : {});
      const { host } = yield* TestHost.TestHost;
      const wait = () =>
        Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, 20)));
          yield* TestHost.settle;
        }).pipe(Effect.exit);
      yield* wait();
      host
        .mounts()
        .filter((m) => m.mount.name === 'TermArea')
        .at(-1)
        ?.answer({ font: true, ...SIZE });
      yield* wait();
      yield* wait();
      const failed = page.all(Locator.className('k-failed')).map((el) => Locator.textOf(el as TestHost.TestElement));
      return {
        failed,
        lines: lines(fake),
        root: page.all(Locator.testId('project.root')).length,
        crashed: page.model() === undefined,
      };
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  it('the project frame with a session whose title is no text shows the text of the fallback and writes the cause once', async () => {
    const got = await open(
      {
        'term:list': () => ({
          sessions: [{ sid: 'a', kind: 'codex', title: { no: 'text' }, color: '#9B7BEA', alive: true }],
        }),
      },
      true,
    );
    expect(got.crashed).toBe(true);
    expect(got.root).toBe(0);
    expect(got.failed).toEqual([
      'This window could not be drawn. Close it and open it again; the cause is in the journal.',
    ]);
    const said = got.lines.filter((l) => l.startsWith('страница Project не нарисована: '));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/TypeError/);
    expect(said[0]).not.toMatch(/\n/);
  });

  it('a part that fails shows its text in its place; its parent stays and is told the cause', async () => {
    const Boom = Html.component({ name: 'Boom', model: Schema.Struct({}), message: UiSchema.TaggedEnum({}) }).make({
      init: () => ({}),
      update: {},
      view: () => {
        throw new Error('a part broke');
      },
    });
    const Msg = UiSchema.TaggedEnum({ Failed: { text: Schema.String } });
    const Parent = Html.component({ name: 'Parent', model: Schema.Array(Schema.String), message: Msg }).make({
      init: () => [],
      update: { Failed: ($, { text }) => [...$.model, text] },
      view: (h, told) =>
        h.div
          .attr('data-told', told.join(' / '))
          .children(
            h.span.class('stays').children('the window'),
            Boom(h, { key: 'boom', ...guarded(h, translator(null), (text) => Msg.Failed({ text })) }),
          ),
    });
    const fake = makeFake({});
    const got = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const page = yield* TestHost.mount(Parent, {});
          yield* TestHost.settle;
          return {
            stays: page.all(Locator.className('stays')).length,
            failed: page.all(Locator.className('k-failed')).map((el) => Locator.textOf(el as TestHost.TestElement)),
            told: page.model(),
          };
        }),
      ).pipe(Effect.provide(Layer.mergeAll(pageLayer(fake.layer), TestHost.layer()))),
    );
    expect(got.stays).toBe(1);
    expect(got.failed).toEqual(['This part of the window could not be drawn; the cause is in the journal.']);
    expect(got.told).toHaveLength(1);
    expect(got.told?.[0]).toMatch(/a part broke/);
  });

  it('every child component of the project frame is a guarded part, with its journal line', () => {
    const text = fs.readFileSync(path.join(ROOT, 'renderer', 'next', 'src', 'project', 'frame.ts'), 'utf8');
    const view = text.slice(text.indexOf('  view: (h, model) => {'));
    const calls = [...view.matchAll(/\b([A-Z]\w+)\(h, \{/g)].map((m) => m[1]);
    const guarded = [...view.matchAll(/\b([A-Z]\w+)\(h, \{\s*(?:key: [^,]+,\s*)?\.\.\.guard\(/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(10);
    expect(guarded).toEqual(calls);
    expect(text).toContain(
      'PartFailed: ($, { part, text }) => $.run(say(`часть окна ${part} не нарисована: ${text}`))',
    );
  });

  it('both pages mount their root with the fallback of the start', () => {
    for (const file of ['project.ts', 'projects.ts']) {
      const text = fs.readFileSync(path.join(ROOT, 'renderer', 'next', 'src', file), 'utf8');
      expect(text, file).toMatch(/\(root, fallback\) => BrowserHost\.mountEffect\(\w+, \{\}, root, \{ fallback \}\)/);
    }
  });
});
