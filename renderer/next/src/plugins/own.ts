// A person's own plugin (a user folder) in a Web Worker (docs/renderer-design.md §6.5; docs/renderer-inventory.md H1, H2),
// from renderer/project-page.js `loadOwn`. The code of the Worker is renderer/plugin-worker.js, the same for both pages.
// - The plugin sees neither the page nor the bridge. The window does for it only what stands in `onmessage` below: a line
//   in the journal, its own main part (call, on), the list of the tabs, and lines of text in three places. Each message is
//   checked: it is foreign code. What it shows is put in as a text, never as markup.
// - The Worker is made from a blob:, not from a file (t1400): so it lives under the policy of the window, which refuses
//   import() over the network, from the disk (t1404) and eval.
// - "Loaded" and "on" are written when the setup has run in the Worker, not when it is asked to.
// - The journal lines are those of the legacy page, word for word.
import type { BuiltInHost } from '../../../../contract/plugin.ts';

/** The part of a Web Worker that is used. */
export type OwnWorker = {
  onmessage: ((ev: MessageEvent) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  readonly postMessage: (message: unknown) => void;
  readonly terminate: () => void;
};
/** What the loader keeps of a plugin and does for it. */
export type OwnPlugin = {
  readonly id: string;
  readonly url: string;
  readonly project: BuiltInHost['project'];
  /** A line in the journal. */
  readonly log: (line: string) => void;
  readonly document: {
    readonly createElement: (name: 'div') => HTMLElement;
    readonly getElementById: (id: string) => HTMLElement | null;
  };
  /** Hides the places that have nothing to show. */
  readonly hidePlaces: () => void;
  /** The plugin has a setup: the loader starts it now, unless it is off, and with each "on" of the settings. */
  readonly ready: (setup: (host: BuiltInHost) => () => void) => void;
  readonly isFailed: () => boolean;
  readonly fail: () => void;
  /** Its setup threw in the Worker: the loader has it on, and it is not. False when it was off already. */
  readonly notOn: () => boolean;
  /** The words for a call of a plugin that is off, in the language of the page. */
  readonly offText: () => string;
};

/** How many lines one plugin may hold in the window. */
const SHOW_MAX = 20;
const PLACES: Readonly<Record<string, string>> = { bottom: 'bottom', right: 'right', side: 'sideFoot' };

/** The code of the blob: one line that takes the Worker's code of the app. The page is at `href`, in renderer/dist/. */
export const workerCode = (href: string): string =>
  `importScripts(${JSON.stringify(new URL('../plugin-worker.js', href).href)});`;
let blobUrl = '';
/** A new Worker; one address for all of the window, made for the first plugin. */
export const makeWorker = (): OwnWorker => {
  blobUrl ||= URL.createObjectURL(new Blob([workerCode(location.href)], { type: 'text/javascript' }));
  return new Worker(blobUrl);
};

/**
 * Loads the plugin into a Worker of its own; the answer comes when its code has run or failed. `make` is called inside the
 * promise: a Worker that cannot be made refuses this plugin, and the loader goes on with the others.
 */
export const loadOwn = (make: () => OwnWorker, pl: OwnPlugin): Promise<void> =>
  new Promise((done) => {
    const { id, log, document: doc } = pl;
    const wk = make();
    /** The lines of the plugin: key -> element. */
    const shown = new Map<string, HTMLElement>();
    /** The host of the activation that is on; null: the plugin is off, and what it asks is not done. */
    let host: BuiltInHost | null = null;
    /** The line about SHOW_MAX is in the journal already. */
    let full = false;
    /** The line "loaded" waits for the first setup that runs. */
    let loadedLater = false;
    const send = (message: { readonly t: string } & Record<string, unknown>) => {
      try {
        wk.postMessage(message);
      } catch (e) {
        log(`плагин ${id}: не отправлено в Worker: ${String(e)}`);
      }
    };
    const sendTerms = () => {
      if (host) send({ t: 'terms', list: host.terminals() });
    };
    const fail = (line: string) => {
      pl.fail();
      log(line);
      done();
    };
    const setup = (h: BuiltInHost) => {
      host = h;
      h.onTerminals(sendTerms);
      send({ t: 'start' });
      sendTerms();
      return () => {
        host = null;
        send({ t: 'stop' });
        for (const el of shown.values()) el.remove();
        shown.clear();
        full = false;
      };
    };
    const show = (placeId: string, key: string, words: unknown, button: boolean) => {
      const box = doc.getElementById(placeId);
      if (!box) return;
      let el = shown.get(key);
      if (!words) {
        el?.remove();
        shown.delete(key);
      } else {
        if (!el && shown.size >= SHOW_MAX) {
          if (!full) log(`плагин ${id}: больше ${SHOW_MAX} строк в окне — новые не показаны`);
          full = true;
          return;
        }
        if (!el || el.parentElement !== box) {
          el?.remove();
          el = doc.createElement('div');
          el.dataset['plugin'] = id;
          el.dataset['key'] = key.slice(0, 64);
          el.style.padding = '2px 8px';
          box.appendChild(el);
          shown.set(key, el);
        }
        el.textContent = String(words as string).slice(0, 500);
        el.onclick = button ? () => send({ t: 'click', key }) : null;
        el.style.cursor = button ? 'pointer' : '';
      }
      pl.hidePlaces();
    };

    wk.onerror = (ev) => {
      ev.preventDefault();
      fail(`плагин ${id}: ошибка в коде: ${ev.message} (строка ${ev.lineno})`);
    };
    wk.onmessage = (ev) => {
      const d = (ev.data && typeof ev.data === 'object' ? ev.data : {}) as Readonly<Record<string, unknown>>;
      switch (d['t']) {
        case 'failed': {
          const why = 'не загрузился';
          fail(`плагин ${id}: ${why}`);
          return;
        }
        case 'log':
          log(`плагин ${id}: ${String(d['m']).slice(0, 2000)}`);
          return;
        case 'started':
          if (d['ok'] === true) {
            if (loadedLater && !pl.isFailed()) log(`плагин ${id}: загружен`);
            loadedLater = false;
            log(`плагин ${id}: включён`);
          } else if (pl.notOn()) {
            host = null;
            log(`плагин ${id}: не включён — ошибка при запуске`);
          }
          return;
        case 'ready':
          loadedLater = d['setup'] === true;
          if (loadedLater) pl.ready(setup);
          else {
            if (!pl.isFailed()) log(`плагин ${id}: загружен`);
            log(`плагин ${id}: kermachPlugin не вызван — не запущен`);
          }
          done();
          return;
        case 'call': {
          const { n, cmd, args } = d;
          const reply = (value: unknown) => send({ t: 'reply', n, value });
          if (!host) reply({ error: pl.offText() });
          else if (typeof cmd === 'string' && Array.isArray(args))
            host.call(cmd, ...(args as never[])).then(reply, (e: unknown) => reply({ error: String(e) }));
          return;
        }
        case 'on': {
          const event = d['event'];
          if (host && typeof event === 'string')
            host.on(event, (payload: unknown) => send({ t: 'event', event, payload }));
          return;
        }
        case 'show': {
          const { place, key } = d;
          if (host && typeof key === 'string' && typeof place === 'string' && Object.hasOwn(PLACES, place))
            show(PLACES[place]!, key, d['text'], d['button'] === true);
        }
      }
    };
    send({ t: 'load', url: pl.url, project: pl.project });
  });
