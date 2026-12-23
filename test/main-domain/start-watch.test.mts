// divergence: D-063 — a window that has no `ready-to-show` for long says why in main.log (issue #408; main/start-watch.ts,
// main/start-report.ts). On a clock of the test and a window without Electron. The two window modules are read as text:
// that they call the watch right before the page is loaded is what the hidden window was missing.
import '../unit/test-names.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { System } from '../../main/start-report.ts';

// The build, as the app loads it: the watch requires the report only when a record is due.
const req = createRequire(import.meta.url);
const { asked, LIMITS, watch } = req('../../dist/main/start-watch.js') as typeof import('../../main/start-watch.ts');
const { report } = req('../../dist/main/start-report.js') as typeof import('../../main/start-report.ts');

const MAIN = path.join(import.meta.dirname, '..', '..', 'main');
const system: System = {
  processes: () => [
    { type: 'GPU', name: 'GPU', pid: 5 },
    { type: 'Utility', name: 'Network Service', pid: 6 },
  ],
  network: () => Promise.resolve([]),
};
const never = () => new Promise<unknown>(() => {});

/** The page answers this; a test changes it. */
let answers: (code: string) => Promise<unknown>;
class FakePage extends EventEmitter {
  mainFrame = { executeJavaScript: (code: string) => answers(code) };
  isLoadingMainFrame = () => true;
  isCrashed = () => false;
  getOSProcessId = () => 77;
}
class FakeWindow extends EventEmitter {
  webContents = new FakePage();
}
const page =
  (state: object, frames = 60) =>
  (code: string) =>
    Promise.resolve(code.includes('requestAnimationFrame') ? frames : { blank: false, dataReady: false, ...state });

let lines: string[] = [];
let app = new EventEmitter();
const open = (o: { page?: 'legacy' | 'next'; disk?: boolean } = {}) => {
  const win = new FakeWindow();
  const step = watch(win, { name: 'окно', page: 'next', disk: false, log: (m) => lines.push(m), app, system, ...o });
  return { win, wc: win.webContents, step };
};
const START = { isMainFrame: true, isSameDocument: false };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  lines = [];
  app = new EventEmitter();
  answers = page({ readyState: 'interactive' });
});
afterEach(() => {
  // Whatever a test left open is closed: the count of waiting windows is one for the process.
  app.emit('before-quit');
  expect(vi.getTimerCount()).toBe(0);
  expect(asked('kermach-app://app/renderer/x.js')).toBeNull();
  vi.useRealTimers();
});

describe('the watch of a start (main/start-watch.ts)', () => {
  it('a window that is ready in time writes nothing and leaves no timer', async () => {
    const { win } = open();
    await pass(5000);
    win.emit('ready-to-show');
    expect(vi.getTimerCount()).toBe(0);
    await pass(200_000);
    expect(lines).toEqual([]);
  });

  it('two records, after 10 s and 50 s more, and no third', async () => {
    open();
    await pass(LIMITS.firstMs - 1);
    expect(lines).toEqual([]);
    await pass(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('ready-to-show нет уже 10000 мс (запись 1 из 2');
    await pass(50_000);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('ready-to-show нет уже 60000 мс (запись 2 из 2');
    await pass(3_600_000);
    expect(lines).toHaveLength(2);
  });

  it('the event after a record is told once, with the time it took', async () => {
    const { win } = open();
    await pass(12_345);
    win.emit('ready-to-show');
    win.emit('ready-to-show');
    await pass(100_000);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('окно: ready-to-show пришёл с опозданием, через 12345 мс');
  });

  it('the event while the record is collected: the record comes first and waits for nothing more', async () => {
    answers = never;
    const { win } = open();
    await pass(10_500);
    expect(lines).toEqual([]);
    win.emit('ready-to-show');
    await pass(0);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('не дождались: окно уже готово');
    expect(lines[1]).toContain('через 10500 мс');
  });

  it('closed or the app quits, before the first record or while it is collected: no line', async () => {
    answers = never;
    for (const [at, how] of [
      [500, 'closed'],
      [500, 'before-quit'],
      [10_500, 'closed'],
      [10_500, 'before-quit'],
    ] as const) {
      const { win } = open();
      await pass(at);
      (how === 'closed' ? win : app).emit(how);
      await pass(0);
      expect(vi.getTimerCount(), `${how} at ${at}`).toBe(0);
      await pass(100_000);
      expect(lines, `${how} at ${at}`).toEqual([]);
      expect(win.webContents.eventNames()).toEqual([]);
    }
  });

  it('the time is by the clock: a timer that fired late, after a sleep, shows it', async () => {
    open();
    vi.setSystemTime(Date.now() + 3 * 3_600_000);
    await pass(10_000);
    expect(lines[0]).toContain('ready-to-show нет уже 10810000 мс');
  });

  it('the process of the page that ends before the event gives its reason at once; after it, nothing', async () => {
    const { win, wc } = open();
    await pass(300);
    wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 5 });
    expect(lines).toEqual(['окно: процесс страницы завершился до ready-to-show, через 300 мс: crashed, код 5']);
    await pass(10_000);
    expect(lines[1]).toContain('процесс страницы: завершился (crashed, код 5)');
    win.emit('ready-to-show');
    lines = [];
    wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 5 });
    expect(lines).toEqual([]);
  });

  it('a page loaded again begins a new count and leaves no old timer', async () => {
    const { win, wc } = open();
    wc.emit('did-start-navigation', START);
    wc.emit('did-navigate');
    await pass(9000);
    wc.emit('did-start-navigation', START);
    await pass(100);
    wc.emit('did-navigate');
    expect(vi.getTimerCount()).toBe(1);
    await pass(5000);
    expect(lines).toEqual([]);
    await pass(5000);
    // From the moment the page was asked for again.
    expect(lines[0]).toContain('ready-to-show нет уже 10100 мс');
    win.emit('ready-to-show');
    lines = [];
    // After the window was ready as well, and a navigation inside the document is none.
    wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
    await pass(20_000);
    expect(lines).toEqual([]);
    wc.emit('did-start-navigation', START);
    wc.emit('did-navigate');
    await pass(10_000);
    expect(lines).toHaveLength(1);
  });

  it('the files of the scheme are kept only while a window waits, two windows together', async () => {
    expect(asked('kermach-app://app/renderer/a.js')).toBeNull();
    const a = open();
    const b = open();
    a.win.emit('ready-to-show');
    asked('kermach-app://app/renderer/theme.css?x=1');
    asked('kermach-app://app/own/my-secret/index.js');
    asked('kermach-app://app/renderer/a.js')?.('200');
    await pass(10_000);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('запрошено 3, без ответа 2 (renderer/theme.css, own/…)');
    expect(lines[0]).not.toContain('my-secret');
    b.win.emit('closed');
    expect(asked('kermach-app://app/renderer/a.js')).toBeNull();
  });
});

describe('the record (main/start-report.ts)', () => {
  const START_OF = (over: object = {}) => ({
    name: 'окно',
    page: 'next' as const,
    disk: false,
    from: Date.now() - 10_000,
    steps: [],
    committed: true,
    loaded: false,
    gone: '',
    state: 'waiting' as const,
    readyAt: 0,
    told: true,
    collecting: true,
    over: new Promise<void>(() => {}),
    end: () => {},
    ...over,
  });
  const text = async (over: object = {}, sys = system) => {
    const r = report(new FakePage(), START_OF(over), [], { n: 1, system: sys, answerMs: 2000 });
    await pass(2000);
    return r;
  };

  it('answers the four questions', async () => {
    answers = page({ readyState: 'complete', dataReady: true }, 0);
    const t = await text({ loaded: true, steps: [{ what: 'загрузка закончена', at: Date.now() - 9000 }] });
    expect(t).toContain('страница загрузилась: да');
    expect(t).toContain('отметка data-ready: да');
    expect(t).toContain('кадров за 1 с: 0');
    expect(t).toContain('процесс страницы: 77, отвечает');
    expect(t).toContain('последний шаг: загрузка закончена, на 1000 мс');
    expect(t).not.toContain('\n');
  });

  it('silence is an answer, within the limit, and one silent question does not silence the others', async () => {
    answers = never;
    const t = await text();
    expect(t).toContain('процесс страницы: 77, нет ответа за 2000 мс');
    expect(t).toContain('кадров за 1 с: нет ответа за 2000 мс');
    expect(t).toContain('сеть Chromium: отвечает');
    answers = page({ readyState: 'interactive' });
    const u = await text({}, { ...system, network: never });
    expect(u).toContain('сеть Chromium: нет ответа за 2000 мс');
    expect(u).toContain('процесс страницы: 77, отвечает');
  });

  it('a page that refuses, and a system that throws, are answers too', async () => {
    answers = () => {
      throw new Error('Render frame was disposed');
    };
    const t = await text(
      {},
      {
        network: () => Promise.reject(new Error('no session')),
        processes: () => {
          throw new Error('no metrics');
        },
      },
    );
    expect(t).toContain('ошибка: Render frame was disposed');
    expect(t).toContain('сеть Chromium: ошибка: no session');
    expect(t).toContain('другие процессы: ошибка: no metrics');
  });

  it('a document that has no root element yet has a state, and no mark', async () => {
    // The question itself is run here, on a document as it is right after the navigation.
    const document = { readyState: 'loading', documentElement: null };
    answers = async (code) =>
      code.includes('requestAnimationFrame')
        ? 0
        : runInNewContext(code, { location: { href: 'kermach-app://app/x.html' }, document });
    const t = await text({});
    expect(t).toContain('readyState: loading');
    expect(t).toContain('отметка data-ready: нет;');
    expect(t).toContain('процесс страницы: 77, отвечает');
  });

  it('the legacy page has no data-ready, and the one from the disk no files of the scheme', async () => {
    const t = await text({ page: 'legacy', disk: true });
    expect(t).toContain('отметка data-ready: у старой страницы её нет');
    expect(t).toContain('файлы страницы: с диска, мимо схемы');
  });
});

describe('both windows are watched', () => {
  it('each calls the watch before its page is loaded, and the scheme tells it of each file', () => {
    for (const f of ['projects-window.ts', 'project-window.ts']) {
      const code = fs.readFileSync(path.join(MAIN, f), 'utf8');
      const at = code.indexOf('startWatch.watch(win');
      expect(at, f).toBeGreaterThan(code.indexOf("win.once('ready-to-show'"));
      expect(at, f).toBeLessThan(code.indexOf('.loadURL(appScheme.pageUrl('));
    }
    expect(fs.readFileSync(path.join(MAIN, 'app-scheme.ts'), 'utf8')).toContain('startWatch.asked(req.url)');
  });

  it('the code that collects a record is not loaded at a start', () => {
    const code = fs.readFileSync(path.join(MAIN, 'start-watch.ts'), 'utf8');
    expect(code).not.toMatch(/^import (?!type)/m);
  });
});
