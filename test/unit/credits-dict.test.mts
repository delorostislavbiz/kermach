// The window part of Credits and its own dictionary, plugins/credits/i18n.<language>.json, which its main part reads. The
// texts in the code are English, so a part without that dictionary is English under every language. A switched-on plugin's
// window part starts before main takes the plugin as on (the step credits-on of test/transcripts/), and its first call is
// refused: the part asks again, and its row has no text until then.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createRequire } from 'node:module';

const { creditsSetup } = createRequire(import.meta.url)('../../plugins/credits/window.js');

/** As much of an element as the part's row and its hidden panel need. */
const element = (): any => {
  const parts = new Map<string, any>();
  return {
    style: {},
    dataset: {},
    hidden: false,
    textContent: '',
    innerHTML: '',
    parentElement: null,
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    addEventListener() {},
    appendChild() {},
    remove() {},
    contains: () => false,
    querySelectorAll: () => [],
    querySelector(s: string) {
      if (!parts.has(s)) parts.set(s, element());
      return parts.get(s);
    },
  };
};

describe('the dictionary of Credits', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** The part under Russian; the first `refused` calls for the dictionary find the plugin off in main. */
  const start = (refused: number, answer: unknown = { dict: { 'credits.title': 'Кредиты' } }) => {
    const rows: any[] = [];
    const asked: string[] = [];
    vi.stubGlobal('document', { createElement: element, head: element(), body: element(), activeElement: null });
    vi.stubGlobal('window', { I18n: { lang: () => '', t: (_: string, en: string) => en, onChange: () => () => {} } });
    const stop = creditsSetup({
      side: { appendChild: (el: any) => rows.push(el), hidden: true },
      call: async (cmd: string, lang: string) => {
        if (cmd !== 'i18n') return { error: 'off' };
        asked.push(lang);
        return asked.length <= refused ? { error: 'off' } : answer;
      },
    });
    const row = () => ({ text: rows[0].querySelector('.lb').textContent, seen: rows[0].style.visibility !== 'hidden' });
    return { asked, row, stop };
  };

  it('is asked for under Russian too, and the row is seen with it', async () => {
    const { asked, row, stop } = start(0);
    expect(row().seen).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(row()).toEqual({ text: 'Кредиты', seen: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual(['ru']);
    stop();
  });

  it('is asked for again after a refusal, and no English text is seen meanwhile', async () => {
    const { asked, row, stop } = start(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(row().seen).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(row()).toEqual({ text: 'Кредиты', seen: true });
    expect(asked).toEqual(['ru', 'ru']);
    stop();
  });

  it('a main part that keeps refusing leaves the row in English, and a closed part asks no more', async () => {
    const { asked, row, stop } = start(Infinity);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(row()).toEqual({ text: 'Credits', seen: true });
    stop();
    const n = asked.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(asked.length).toBe(n);
  });

  it('an answer that comes after the language has changed is not taken', async () => {
    let lang = '';
    let changed = () => {};
    const rows: any[] = [];
    const answers = new Map<string, (r: unknown) => void>();
    const onChange = (cb: () => void) => {
      changed = cb;
      return () => {};
    };
    vi.stubGlobal('document', { createElement: element, head: element(), body: element(), activeElement: null });
    vi.stubGlobal('window', { I18n: { lang: () => lang, t: (_: string, en: string) => en, onChange } });
    const stop = creditsSetup({
      side: { appendChild: (el: any) => rows.push(el), hidden: true },
      call: async (cmd: string, l: string) =>
        cmd === 'i18n' ? new Promise((done) => answers.set(l, done)) : { error: 'off' },
    });
    const text = () => rows[0].querySelector('.lb').textContent;
    lang = 'uk';
    changed();
    expect([...answers.keys()]).toEqual(['ru', 'uk']);
    answers.get('uk')?.({ dict: { 'credits.title': 'Кредити' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toBe('Кредити');
    answers.get('ru')?.({ dict: { 'credits.title': 'Кредиты' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(text()).toBe('Кредити');
    stop();
  });

  it('no dictionary of the language is an answer: the row is seen at once', async () => {
    const { asked, row, stop } = start(0, { dict: null });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(row()).toEqual({ text: 'Credits', seen: true });
    expect(asked).toEqual(['ru']);
    stop();
  });
});
