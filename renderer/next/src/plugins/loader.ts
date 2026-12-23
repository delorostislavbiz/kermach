// The loader of the plugins (docs/renderer-design.md §6.3–§6.5; docs/renderer-inventory.md H1–H3), from
// renderer/project-page.js `loadPlugin`, `kermachPlugin`, `kermachPluginCore`, `startPlugin`, `stopPlugin` and the
// settings' start and stop: the plugins' code as <script> tags, and their hosts.
// - The tags go in the order of `plugins:list`, with `async = false`: they run in that order, not in the order they
//   load, so the rows at the bottom of the left panel keep their places (t520).
// - `kermachPlugin` takes the plugin's id from the tag the loader put in, not from its `data-plugin`: a tag the window
//   did not put in gets no host (t1671 and d530: d530 is the old decision named in project-page.js:2575, not a row of
//   docs/divergence-register.md). So does `kermachPluginCore`, called at load whether the plugin is on.
// - A plugin starts when it calls `kermachPlugin`, unless the list or the settings say it is off; the settings then
//   start and stop it (t220). Its stop function, its watchers of the tabs and its subscriptions go with the stop.
// - A user plugin (a user folder) has no tag: it runs in a Web Worker (H1, own.ts). While it is off its code is not
//   loaded at all; that is done when the person turns it on in the settings (H2, t855).
// - `settled()` is how long the first terminal request waits for the tags: until they ran, or 500 ms (t277). The 500 ms
//   begin when `plugins:list` is asked, the settings are read and the browser's tag has run or failed, as on the legacy
//   page (#339). A window whose project never comes starts no loader, so it asks for no terminals
//   (project-page.js:40). The legacy browser is a plain tag: one that never answers holds the whole page there; here the
//   clock begins 500 ms later without it.
// - The browser's window part (§6.4, request 16б) has no plugin.json: its tag goes in first, and once it ran
//   `KermachBrowser` is started with its own host (browser-host.ts), when the settings came and do not turn it off (t188).
//   Its tag is not under the check of t1671 and its errors are not named, as the fixed tag of renderer/index.html:215.
// - The journal lines are those of the legacy page, word for word.
import type { CoreHook, BuiltInHost } from '../../../../contract/plugin.ts';
import type { Raw } from '../adapter/raw.ts';
import { makeCaps } from './caps.ts';
import { browserHost, BROWSER_URL, type BrowserWindow } from './browser-host.ts';
import { makeHost, type Activation, type HostPage } from './host.ts';
import { loadOwn, makeWorker, type OwnWorker } from './own.ts';

/** A plugin as `plugins:list` gives it. */
type Listed = {
  readonly id: string;
  readonly url: string;
  readonly enabled?: boolean;
  readonly defaultOn?: boolean;
  readonly own?: boolean;
};
type Entry = {
  setup: ((host: BuiltInHost, act: Activation) => unknown) | null;
  stop: (() => void) | null;
  on: boolean;
  /** A user plugin: its Worker says when it is on, and the line in the journal waits for that. */
  own?: boolean;
};
type Settings = { readonly plugins?: Readonly<Record<string, unknown>> } | null;
/** The part of the page the loader writes in: its document and its window. */
export type LoaderPage = {
  readonly document: Pick<Document, 'createElement' | 'getElementById' | 'currentScript'> & {
    readonly body: Pick<HTMLElement, 'appendChild'>;
  };
  readonly window: Record<string, unknown> & Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** Makes the Worker of a user plugin; without it a Web Worker of the window. */
  readonly worker?: () => OwnWorker;
};
/** The settings of the page: the last ones read, null before, and each new one. */
export type SettingsSource = {
  readonly now: () => Settings;
  readonly subscribe: (cb: (settings: Settings) => void) => () => void;
  /** The first read of the settings failed: its error, at once if it failed before. */
  readonly failure?: (cb: (why: string) => void) => () => void;
};

/** How long the first terminal request waits for the plugins' code (t277): code from disk loads in tens of ms. */
export const PLUGINS_WAIT_MS = 500;

let settledNow: Promise<void> | null = null;
let settle: () => void = () => undefined;
const settling = (): Promise<void> => (settledNow ??= new Promise<void>((r) => void (settle = r)));
let beganNow: Promise<void> | null = null;
let begin: () => void = () => undefined;
const beginning = (): Promise<void> => (beganNow ??= new Promise<void>((r) => void (begin = r)));
const wait = (): Promise<void> => new Promise<void>((r) => setTimeout(r, PLUGINS_WAIT_MS));
/** The tags ran, or failed to load, or 500 ms went by since the clock began. */
export const settled = (): Promise<void> => Promise.race([settling(), beginning().then(wait)]);

/** An error as the legacy journal writes it: its stack, else its text. */
const why = (e: unknown): string => (e instanceof Error && e.stack) || String(e);
const visible = (el: unknown): boolean =>
  [...((el as HTMLElement | null)?.children ?? [])].some((c) => !(c as HTMLElement).hidden);

/** Starts the loading. The answer stops what listens: the settings and the errors of the page. */
export const startPlugins = (
  raw: Raw,
  page: HostPage,
  at: LoaderPage,
  settings: SettingsSource,
  browser?: BrowserWindow,
) => {
  const { document: doc, window: w } = at;
  const log = (line: string) => raw.log(line);
  /** A plugin's code address -> its id: an error in its code reaches the journal with its name. */
  const urls = new Map<string, string>();
  const plugins = new Map<string, Entry>();
  /** Whether a plugin is on by the latest settings, and by the list while the settings have no word on it. */
  const want = new Map<string, boolean>();
  const defaultOn = new Map<string, boolean>();
  const failed = new Set<string>();
  const offs = new Map<string, (() => void)[]>();
  const watchers: { readonly id: string; readonly cb: () => void }[] = [];
  const watchFailed = new Set<string>();
  /** The tags the loader put in -> the plugin's id. */
  const ownTags = new WeakMap<object, string>();
  /** The user plugins that are off since the start: their code is not loaded yet. */
  const ownLater = new Map<string, Listed>();
  const workers: OwnWorker[] = [];

  const keep = (id: string) => (off: () => void) => {
    const list = offs.get(id) ?? [];
    list.push(off);
    offs.set(id, list);
    return off;
  };
  const hidePlaces = () => {
    for (const id of ['bottom', 'right', 'sideFoot']) {
      const el = doc.getElementById(id);
      if (el) el.hidden = !visible(el);
    }
  };

  /** Tells one watcher of the tabs. An error in it is one line of the journal, and does not stop the others. */
  const tell = (p: { readonly id: string; readonly cb: () => void }) => {
    try {
      p.cb();
    } catch (e) {
      if (watchFailed.has(p.id)) return;
      watchFailed.add(p.id);
      log(`плагин ${p.id}: ошибка в onTerminals: ${String(e)} (дальше в журнал не пишется)`);
    }
  };
  const start = (id: string) => {
    const entry = plugins.get(id);
    if (!entry || !entry.setup || entry.on) return;
    entry.on = true;
    try {
      const act: Activation = { watch: (cb) => void watchers.push({ id, cb }), keep: keep(id) };
      const stop = entry.setup(makeHost(raw, page, id, act), act);
      entry.stop = typeof stop === 'function' ? (stop as () => void) : null;
      if (!entry.own) log(`плагин ${id}: включён`);
    } catch (e) {
      entry.on = false;
      failed.add(id);
      log(`плагин ${id}: ошибка при запуске: ${why(e)}`);
    }
  };
  const stop = (id: string) => {
    const entry = plugins.get(id);
    if (!entry || !entry.on) return;
    entry.on = false;
    try {
      entry.stop?.();
    } catch (e) {
      log(`плагин ${id}: ошибка при остановке: ${why(e)}`);
    }
    entry.stop = null;
    for (let i = watchers.length - 1; i >= 0; i--) if (watchers[i]?.id === id) watchers.splice(i, 1);
    for (const off of offs.get(id) ?? []) off();
    offs.delete(id);
    // The empty places are hidden again.
    hidePlaces();
    log(`плагин ${id}: выключен`);
  };

  /** The tag of the script that runs now, if the loader put it in; the line says why not otherwise. */
  const tagOf = (name: string): string | null => {
    const s = doc.currentScript as HTMLScriptElement | null;
    if (!s || !s.dataset['plugin']) {
      log(`${name} вызван не из кода плагина при загрузке — пропущен`);
      return null;
    }
    const id = ownTags.get(s);
    if (!id) log(`${name}: тег ${String(s.dataset['plugin']).slice(0, 64)} вставлен не окном — пропущен`);
    return id ?? null;
  };
  const kermachPlugin = (setup: (host: BuiltInHost) => unknown) => {
    const id = tagOf('kermachPlugin');
    if (!id) return;
    const entry = plugins.get(id) ?? { setup: null, stop: null, on: false };
    plugins.set(id, entry);
    entry.setup = setup;
    if (want.get(id) !== false) start(id);
  };
  const kermachPluginCore = (setup: (core: CoreHook) => void) => {
    const id = tagOf('kermachPluginCore');
    if (!id) return;
    try {
      setup({
        id,
        caps: makeCaps(raw, page, (off) => off),
        call: (cmd, ...args) => raw.plugin.call(id, cmd, ...(args as never[])),
      });
    } catch (e) {
      log(`плагин ${id}: ошибка в kermachPluginCore: ${why(e)}`);
    }
  };
  // The old name from before t1307 is part of plugin interface v1 (ADR 0008).
  Object.assign(w, { kermachPlugin, terminalusPlugin: kermachPlugin, kermachPluginCore });

  // Dialogs.onSettings and Dialogs.change of the legacy dialogs.js, which the Frame and Markdown plugins call at their
  // load; `menu` and `rename` are put on the page before (shared/globals.ts).
  const subs = new Set<(s: Settings) => void>();
  const onSettings = (fn: (s: Settings) => void) => {
    subs.add(fn);
    const cur = settings.now();
    if (cur) fn(cur);
    return () => void subs.delete(fn);
  };
  /** The settings as the page has them: the last ones read, or the ones `change` made before main said them. */
  let cur: Settings = settings.now();
  /**
   * Changes a part of the settings: the page sees the new value at once (the listeners and the plugins that start or stop
   * with it), then main saves it and tells every window. `plugins` and `agents` merge one level deep. Before the settings
   * are read it answers null and asks nothing.
   */
  const change = (
    t: { readonly settings: { readonly set: (patch: unknown) => unknown } },
    patch: Record<string, any>,
  ) => {
    if (!cur) return Promise.resolve(null);
    const base = cur as Record<string, any>;
    const next = {
      ...base,
      ...patch,
      plugins: { ...base['plugins'], ...patch['plugins'] },
      agents: { ...base['agents'], ...patch['agents'] },
    } as Settings;
    apply(next);
    return t.settings.set(patch);
  };
  w['Dialogs'] = { ...(w['Dialogs'] as object | undefined), onSettings, change };
  /** Switched on in the window, and main has not said so yet. */
  const unconfirmed = new Set<string>();
  const apply = (s: Settings) => {
    if (!s) return;
    cur = s;
    for (const fn of subs) fn(s);
    // A user plugin is turned on: only now is its code loaded, and its setup starts by itself.
    for (const [id, pl] of ownLater) {
      if (s.plugins?.[id] !== true) continue;
      ownLater.delete(id);
      want.set(id, true);
      // A Worker that cannot be made is a refusal in the console, as on the legacy page; the journal has no line of it.
      void startOwn(pl);
    }
    for (const id of plugins.keys()) {
      const word = s.plugins?.[id];
      const on = typeof word === 'boolean' ? word : defaultOn.get(id) !== false;
      // Known before this change and not on: switched on in the window now, not at the load of the page.
      const live = on && want.has(id) && !plugins.get(id)?.on;
      want.set(id, on);
      if (on) start(id);
      else stop(id);
      // The tabs do not change with the switch, so nothing else would tell the plugin of them, and the main part of the
      // Roadmap starts with that call (D-057). The page switches before main writes the setting, and until then main
      // refuses the plugin's calls: so once more with the next settings, those main sends after the write (#366).
      // A user plugin sends itself the list in its setup (own.ts).
      const entry = plugins.get(id);
      const again = unconfirmed.delete(id);
      if (!entry?.on || entry.own || !(live || again)) continue;
      if (live) unconfirmed.add(id);
      for (const p of watchers.filter((one) => one.id === id)) tell(p);
    }
  };
  let read: () => void = () => undefined;
  const settingsRead = new Promise<void>((done) => void (read = done));
  const unsubscribe = settings.subscribe((s) => {
    apply(s);
    if (s) read();
  });
  if (settings.now()) read();
  // A refusal is an answer too: what waits for the settings does not wait for good.
  const stopRead = settings.failure?.(() => read());
  let stopFailure: () => void = () => undefined;

  const onError = (ev: Event) => {
    const e = ev as ErrorEvent;
    const id = urls.get(e.filename);
    if (!id) return;
    failed.add(id);
    log(`плагин ${id}: ошибка в коде: ${e.message} (строка ${e.lineno})`);
  };
  w.addEventListener('error', onError);

  /** The browser's tag: in first, so it runs first; it waits for the settings, as the legacy `SD.watch` (t188). */
  const browserRan = browser ? loadBrowser(browser) : Promise.resolve();
  function loadBrowser(win: BrowserWindow): Promise<void> {
    let offFailure: () => void = () => undefined;
    const s = doc.createElement('script');
    s.src = BROWSER_URL;
    s.async = false;
    const ran = new Promise<void>((done) => {
      s.onload = () => {
        const kb = w['KermachBrowser'];
        if (typeof kb === 'function') {
          plugins.set('browser', {
            stop: null,
            on: false,
            setup: (_host, act) => kb(browserHost(raw, page, win, act)),
          });
          const cur = settings.now();
          if (cur) {
            want.set('browser', cur.plugins?.['browser'] !== false);
            if (want.get('browser')) start('browser');
          }
          offFailure =
            settings.failure?.((e) => {
              if (!settings.now()) log(`браузер не запустился: настройки не получены (${e})`);
            }) ?? offFailure;
        }
        done();
      };
      s.onerror = () => done();
    });
    doc.body.appendChild(s);
    stopFailure = () => offFailure();
    return ran;
  }
  const load = (pl: Listed): Promise<void> => {
    const s = doc.createElement('script');
    s.src = pl.url;
    s.async = false;
    s.dataset['plugin'] = pl.id;
    ownTags.set(s, pl.id);
    const ran = new Promise<void>((done) => {
      s.onload = () => {
        if (!failed.has(pl.id)) log(`плагин ${pl.id}: загружен`);
        done();
      };
      s.onerror = () => {
        log(`плагин ${pl.id}: не загрузился (${pl.url})`);
        done();
      };
    });
    doc.body.appendChild(s);
    return ran;
  };
  function startOwn({ id, url }: Listed): Promise<void> {
    const { project } = page;
    const make = () => {
      const wk = (at.worker ?? makeWorker)();
      workers.push(wk);
      return wk;
    };
    return loadOwn(make, {
      id,
      url,
      project: { id: project.id, name: project.name, path: project.path, color: project.color, icon: project.icon },
      log,
      document: doc,
      hidePlaces,
      ready: (setup) => {
        // The entry stays when there is one: a second "ready", made by the plugin, starts nothing twice.
        const entry = plugins.get(id) ?? { setup, stop: null, on: false, own: true };
        plugins.set(id, entry);
        entry.setup = setup;
        if (want.get(id) !== false) start(id);
      },
      isFailed: () => failed.has(id),
      fail: () => void failed.add(id),
      notOn: () => {
        const entry = plugins.get(id);
        if (!entry?.on) return false;
        entry.on = false;
        entry.stop = null;
        failed.add(id);
        return true;
      },
      offText: () => page.tr().t('page.pluginOff', 'The plugin is off'),
    });
  }
  const loaded = raw.plugins
    .list()
    .then((answer) => {
      const list = (Array.isArray(answer) ? answer : []) as readonly Listed[];
      const loads: Promise<void>[] = [];
      for (const pl of list) {
        want.set(pl.id, pl.enabled !== false);
        defaultOn.set(pl.id, pl.defaultOn !== false);
        urls.set(pl.url, pl.id);
        if (pl.own && pl.enabled === false) {
          ownLater.set(pl.id, pl);
          log(`плагин ${pl.id}: свой, выключен — код не загружен`);
          continue;
        }
        loads.push(pl.own ? startOwn(pl) : load(pl));
      }
      return Promise.all(loads);
    })
    .then(
      () => undefined,
      (e: unknown) => log(`список плагинов не получен: ${String(e)}`),
    )
    .then(() => browserRan)
    .finally(() => {
      void settling();
      settle();
    });

  // `plugins:list` is asked above; now the settings and the browser's tag, and the clock of `settled()` begins.
  void settingsRead
    .then(() => Promise.race([browserRan, wait()]))
    .then(() => {
      void beginning();
      begin();
    });

  return {
    loaded,
    /** The tabs of the page changed: the plugins' watchers are told. */
    told: () => {
      // A watcher may stop its plugin: the list is copied first.
      for (const p of watchers.slice()) tell(p);
    },
    dispose: () => {
      unsubscribe();
      stopRead?.();
      stopFailure();
      for (const wk of workers) wk.terminate();
      w.removeEventListener('error', onError);
    },
  };
};
