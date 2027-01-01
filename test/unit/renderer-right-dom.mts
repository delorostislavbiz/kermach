// The DOM of the right panel for the Play of P9: `#right` and `#sideFoot` belong to the plugins, so the page's mount
// (project/right-mount.ts) reads their rows and presses them. TestHost records a mount and does not run its body; here the
// real body runs (`Mount.run`) over this made-up DOM, takes the args the page's view gives it and answers the page.
// A row of a plugin opens and closes its panel `<id>-panel` in #right, as the built-in plugins do.
import { Effect, Queue, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Locator, TestHost } from 'effect/ui/testing';
import { vi } from 'vite-plus/test';
import { RightPanel } from '../../renderer/next/src/project/right-mount.ts';

const classes = () => {
  const set = new Set<string>();
  return {
    set,
    add: (c: string) => void set.add(c),
    remove: (c: string) => void set.delete(c),
    contains: (c: string) => set.has(c),
    toggle: (c: string, on: boolean) => {
      if (on) set.add(c);
      else set.delete(c);
    },
  };
};

/** A row in #sideFoot: of a plugin of the program, or a line of a person's plugin (plugins/own.ts), which has no id. */
type SideRow = {
  readonly id: string;
  hidden: boolean;
  textContent: string;
  readonly dataset: Record<string, string>;
  readonly click: () => void;
};

export const rightDom = (rows: ReadonlyArray<readonly [id: string, text: string]>) => {
  const observers: Array<{ target: unknown; run: () => void }> = [];
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(private readonly run: () => void) {}
      observe(target: unknown) {
        observers.push({ target, run: this.run });
      }
      disconnect() {}
    },
  );
  vi.stubGlobal('ResizeObserver', undefined);
  const changed = (target: unknown) => {
    for (const o of observers) if (o.target === target) o.run();
  };
  /** What was pressed on the rows of the plugins and on their icon, in order. */
  const pressed: string[] = [];
  /** The width of the panel's strip and of each of its captions. */
  const size = { room: 600, tab: 100, main: 1400 };
  /** The border of the middle and the right panel, and the margins at the left and the right of a panel. */
  const frame = { border: 0, margins: {} as Record<string, readonly [number, number]> };
  const rect = () => ({ left: 700, top: 40, width: size.room });
  const badge = {
    hidden: false,
    textContent: '',
    title: '',
    click: () => void pressed.push('badge'),
  };
  let page: TestHost.TestRoot<any, any, any, any> | null = null;
  const drawn = (id: string) => page?.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
  const panels: Array<{ id: string; hidden: boolean; parentElement: unknown }> = [];
  const right = {
    id: 'right',
    children: panels,
    style: {} as Record<string, string>,
    get hidden() {
      return !panels.some((p) => !p.hidden);
    },
    getBoundingClientRect: rect,
    get clientLeft() {
      return frame.border;
    },
    get clientTop() {
      return frame.border;
    },
    get clientWidth() {
      return size.room - 2 * frame.border;
    },
  };
  /** The panels that stand in a tab of the middle, by their id. */
  const inTab = new Map<string, unknown>();
  /** The panel of a row goes to a tab of the middle, as "Full window" of Roadmap and History puts it there. */
  const toTab = (id: string) => {
    const at = panels.findIndex((p) => p.id === `${id}-panel`);
    if (at >= 0) panels.splice(at, 1);
    inTab.set(`${id}-panel`, { id: `${id}-panel`, hidden: false, parentElement: { id: '' } });
    changed(right);
  };
  const sideRows = rows.map(([id, text]): SideRow => ({
    id,
    hidden: false,
    textContent: text,
    dataset: {},
    click: () => {
      pressed.push(id);
      // A row that is not of a panel (Tasks, a plugin with its own window) opens nothing here.
      if (id === 'plugin-mail') return;
      // Its panel stands in a tab of the middle: the row shows that tab, and nothing opens here.
      if (inTab.has(`${id}-panel`)) return;
      let panel = panels.find((p) => p.id === `${id}-panel`);
      if (panel) panel.hidden = !panel.hidden;
      else panels.push((panel = { id: `${id}-panel`, hidden: false, parentElement: right }));
      changed(right);
    },
  }));
  const sideFoot = { id: 'sideFoot', children: sideRows };
  const box = (width: number) => ({ getBoundingClientRect: () => ({ width }), classList: classes() });
  const stripClasses = classes();
  const tabs = () =>
    ((drawn('rtabs')?.children ?? []) as TestHost.TestElement[])
      .filter((c) => c.attrs?.['data-op'])
      .map(() => box(size.tab));
  const rtabs = {
    id: 'rtabs',
    style: {} as Record<string, string>,
    classList: stripClasses,
    get hidden() {
      return drawn('rtabs')?.attrs['hidden'] !== undefined;
    },
    get clientWidth() {
      return size.room;
    },
    // The tabs, three icons of 20 px and the spacer, which is not counted.
    get children() {
      return [...tabs(), box(20), box(20), box(20)];
    },
    querySelectorAll: tabs,
  };
  const themed = new Set<() => void>();
  const win = Object.assign(new EventTarget(), {
    Theme: { onChange: (cb: () => void) => (themed.add(cb), () => void themed.delete(cb)) },
    devicePixelRatio: 1,
    getComputedStyle: (el: { readonly id?: string }) => {
      const [left, end] = frame.margins[el.id ?? ''] ?? [0, 0];
      const border = el.id === 'center' ? `${frame.border}px` : '0px';
      return {
        columnGap: '0',
        paddingLeft: '0',
        paddingRight: '0',
        marginLeft: `${left}px`,
        marginRight: `${end}px`,
        borderLeftWidth: border,
        borderRightWidth: border,
      };
    },
  });
  const html = { classList: classes(), dataset: {} as Record<string, string> };
  const byId: Record<string, unknown> = {
    right,
    sideFoot,
    rtabs,
    center: { id: 'center' },
    main: {
      get clientWidth() {
        return size.main;
      },
    },
    ...Object.fromEntries(sideRows.map((r) => [r.id, r])),
  };
  const fonts = new EventTarget();
  const doc = {
    documentElement: html,
    body: { classList: classes() },
    fonts,
    defaultView: win,
    getElementById: (id: string) => byId[id] ?? panels.find((p) => p.id === id) ?? inTab.get(id) ?? null,
    querySelector: (q: string) => (q === '#plugin-history .wn' ? badge : null),
  };
  const grip = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    classList: classes(),
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
  const pointer = (type: string, clientX: number) =>
    grip.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, clientX }));

  /** Runs the body of the page's mount; `sync` gives it the args the view has now and lets both sides answer. */
  const run = (root: TestHost.TestRoot<any, any, any, any>) =>
    Effect.gen(function* () {
      page = root;
      const { host } = yield* TestHost.TestHost;
      const mounted = () =>
        host
          .mounts()
          .filter((m) => m.mount.name === 'RightPanel')
          .at(-1)!;
      const changes = yield* Queue.unbounded<any>();
      let given = mounted().mount.args as any;
      yield* Effect.forkScoped(
        Mount.run(RightPanel, {
          node: grip as never,
          args: given,
          changes: Stream.fromQueue(changes),
          send: (told) => Effect.sync(() => mounted().answer(told)),
        }),
      );
      const settle = Effect.gen(function* () {
        yield* Effect.promise(() => new Promise((r) => setTimeout(r, 10)));
        yield* TestHost.settle;
      });
      const sync = Effect.gen(function* () {
        // Turns until the args stay: the page's args go to the body, the body presses a row and tells, the page draws
        // again. At least two: the timers of the body run in the first.
        for (let turn = 0; turn < 4; turn++) {
          yield* settle;
          const args = mounted().mount.args as any;
          if (args !== given) yield* Queue.offer(changes, (given = args));
          else if (turn > 0) break;
        }
      });
      yield* sync;
      return sync;
    });

  return {
    run,
    pressed,
    size,
    frame,
    /** The place of the strip over the panel. */
    strip: () => [rtabs.style['left'], rtabs.style['top'], rtabs.style['width']],
    badge,
    html: html.classList,
    width: () => right.style['width'],
    toTab,
    open: () => panels.filter((p) => !p.hidden).map((p) => p.id),
    /** The left button goes down on the edge of the panel, moves, and is let go. */
    edge: {
      down: (x: number) => void pointer('pointerdown', x),
      move: (x: number) => void pointer('pointermove', x),
      up: (x: number) => void pointer('pointerup', x),
    },
    /** The "History" row draws its icon again. */
    rowsChanged: () => changed(sideFoot),
    fontsLoaded: () => fonts.dispatchEvent(new Event('loadingdone')),
    /** A person's plugin puts a line at the bottom of the left panel, with its text; '' takes it away (own.ts `show`). */
    line: (plugin: string, key: string, text: string) => {
      const at = sideRows.findIndex((r) => r.dataset['plugin'] === plugin && r.dataset['key'] === key);
      if (!text) sideRows.splice(at, 1);
      else if (at >= 0) sideRows[at]!.textContent = text;
      else
        sideRows.push({
          id: '',
          hidden: false,
          textContent: text,
          dataset: { plugin, key },
          click: () => void pressed.push(`${plugin} ${key}`),
        });
      changed(sideFoot);
    },
    look: (ui: string) => {
      html.dataset['ui'] = ui;
      changed(html);
    },
    resized: () => win.dispatchEvent(new Event('resize')),
    /** Another theme of the same look: window.Theme tells it; `data-ui` and the place do not change. */
    themeChanged: () => themed.forEach((cb) => cb()),
  };
};
