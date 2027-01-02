// The window part of the roadmap plugin on a page of stand-ins: the real board-view.js, check-form.js and window.js draw the
// answer of the main part, no browser is started.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { expect, vi } from 'vite-plus/test';
import { I18n as RU } from './ru-words.mts';

const PLUGIN = path.join(import.meta.dirname, '..', '..', 'plugins', 'roadmap');

/** An element as far as the window of the plugin uses one: a part is made when it is asked for, any other member does nothing. */
function fakeElement(): any {
  const parts = new Map<string, any>();
  const heard: ((ev: unknown) => void)[] = [];
  const own: Record<string | symbol, unknown> = {
    hidden: true,
    checked: false,
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [],
    addEventListener: (what: string, fn: (ev: unknown) => void) => {
      if (what === 'click') heard.push(fn);
    },
    /** A click on a part of it that this selector finds and no other one does. */
    clickOn: (selector: string, dataset: object) =>
      heard.forEach((fn) => fn({ target: { closest: (s: string) => (s === selector ? { dataset } : null) } })),
    querySelector(selector: string) {
      if (!parts.has(selector)) parts.set(selector, fakeElement());
      return parts.get(selector);
    },
  };
  return new Proxy(own, { get: (o, k) => (k in o ? o[k] : () => undefined) });
}

/** The board as the plugin draws it from this answer of the main part; with a phase the page of that phase. */
export async function picture(answer: unknown, phase = ''): Promise<string> {
  const made: any[] = [];
  const nothing = () => {};
  const quiet = { addEventListener: nothing, removeEventListener: nothing };
  const createElement = () => made[made.push(fakeElement()) - 1];
  let setup: (host: unknown) => () => void = () => nothing;
  const I18n = { ...RU, lang: 'ru', onChange: () => nothing };
  const page = vm.createContext({
    window: { ...quiet, I18n },
    document: { ...quiet, createElement, head: fakeElement(), body: fakeElement() },
    localStorage: { getItem: () => null },
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    I18n,
    kermachPlugin: (fn: typeof setup) => (setup = fn),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });
  // The picture first, as in a window that has loaded it already.
  for (const file of ['board-view.js', 'check-form.js', 'window.js'])
    vm.runInContext(fs.readFileSync(path.join(PLUGIN, file), 'utf8'), page);
  const answers: Record<string, unknown> = { state: { open: true }, board: JSON.parse(JSON.stringify(answer)) };
  const stop = setup({
    project: { id: 'p1', name: 'shop', path: 'shop' },
    side: fakeElement(),
    right: fakeElement(),
    log: nothing,
    on: nothing,
    onTerminals: nothing,
    terminals: () => [],
    call: async (cmd: string) => answers[cmd] ?? {},
  });
  try {
    const html = await vi.waitFor(() => {
      const drawn = made.map((e) => String(e.querySelector('.rbody').innerHTML)).join('');
      if (!drawn.includes('class="box errs"')) expect(drawn).toMatch(ROW);
      return drawn;
    }, 20000);
    if (!phase) return html;
    for (const e of made) e.querySelector('.rbody').clickOn('[data-ophase]', { ophase: phase });
    return made.map((e) => String(e.querySelector('.rphase').innerHTML)).join('');
  } finally {
    stop();
  }
}

const ROW = /<div class="card [^"]*" data-id="(t\d+)".*?<span class="why2[^>]*>(.*?)<\/span><span class="act">/s;

/** The rows of the cards of such a picture: card → what its row says of its state. */
export const rowsOf = (html: string): Record<string, string> =>
  Object.fromEntries(
    [...html.matchAll(new RegExp(ROW, 'gs'))].map((m) => [m[1]!, m[2]!.replace(/<[^>]*>/g, '').trim()]),
  );

/** The rows of the cards as the plugin draws them from this answer of the main part. */
export const drawn = async (answer: unknown): Promise<Record<string, string>> => rowsOf(await picture(answer));
