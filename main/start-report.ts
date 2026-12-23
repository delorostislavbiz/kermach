// The record of a window that has no `ready-to-show` yet (issue #408, divergence D-063; main/start-watch.ts says when it
// is written). It answers the owners' four questions — did the page load, is `data-ready` set, does it draw frames, is
// the renderer alive — and names the last step reached and the files the scheme has not answered.
// One line of main.log. No path of the disk, no name of a project or of a plugin of the person's own is in it.
import os from 'node:os';
import type { Page, Served, Start } from './start-watch.ts';

/** What the record asks of Electron (main/adapters/electron/start-system.ts). */
export interface System {
  processes(): { readonly type: string; readonly name: string; readonly pid: number }[];
  /** Something only the network process of Chromium can answer. */
  network(): Promise<unknown>;
}

type Answer = { readonly v: unknown } | { readonly no: string };

const STATE = `({
  blank: location.href === 'about:blank',
  readyState: document.readyState,
  dataReady: !!document.documentElement && document.documentElement.hasAttribute('data-ready'),
})`;
/** How many animation frames the page gets in one second. */
const FRAMES =
  'new Promise((done) => { let n = 0; const f = () => { n++; requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => done(n), 1000); })';

const short = (e: unknown): string =>
  String((e as { message?: unknown } | null)?.message ?? e)
    .split('\n')[0]!
    .slice(0, 200);
const yes = (v: boolean): string => (v ? 'да' : 'нет');

export async function report(
  wc: Page,
  s: Start,
  served: readonly Served[],
  o: { n: 1 | 2; system: System; answerMs: number },
): Promise<string> {
  /** Each question has its own limit, and silence is an answer. */
  const ask = async (question: () => Promise<unknown>): Promise<Answer> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        question().then((v) => ({ v })),
        s.over.then(() => ({ no: 'не дождались: окно уже готово' })),
        new Promise<Answer>((r) => {
          timer = setTimeout(() => r({ no: `нет ответа за ${o.answerMs} мс` }), o.answerMs);
        }),
      ]);
    } catch (e) {
      return { no: `ошибка: ${short(e)}` };
    } finally {
      clearTimeout(timer);
    }
  };
  const now = <T>(f: () => T): T | string => {
    try {
      return f();
    } catch (e) {
      return `ошибка: ${short(e)}`;
    }
  };

  // What main knows by itself is read first, before the answers are waited for.
  const passed = Date.now() - s.from;
  const steps = [
    ...s.steps,
    ...served
      .filter((r) => r.at >= s.from)
      .flatMap((r) => [
        { what: `запрошен ${r.file}`, at: r.at },
        ...(r.done ? [{ what: `отдан ${r.file} (${r.how})`, at: r.done }] : []),
      ]),
  ].sort((a, b) => a.at - b.at);
  const last = steps.at(-1);
  const mine = served.filter((r) => r.at >= s.from);
  const open = mine.filter((r) => !r.done).map((r) => r.file);
  const loading = now(() => wc.isLoadingMainFrame());
  const crashed = now(() => wc.isCrashed());
  const pid = now(() => wc.getOSProcessId());
  const others = now(() =>
    o.system
      .processes()
      .filter((p) => p.type === 'GPU' || /network/i.test(p.name))
      .map((p) => `${p.type === 'GPU' ? 'GPU' : 'сеть'} ${p.pid}`)
      .join(', '),
  );

  // webContents.executeJavaScript waits for the end of the load, so a page that is still loading would look silent. The
  // one of the frame does not wait.
  const [state, frames, network] = await Promise.all([
    ask(() => wc.mainFrame.executeJavaScript(STATE)),
    ask(() => wc.mainFrame.executeJavaScript(FRAMES)),
    ask(() => o.system.network()),
  ]);
  const seen = 'v' in state ? (state.v as { blank: boolean; readyState: string; dataReady: boolean }) : null;
  const silent = 'no' in state ? state.no : '';
  const mark =
    s.page === 'legacy'
      ? 'у старой страницы её нет'
      : !seen
        ? silent
        : seen.blank
          ? 'нет, документа ещё нет'
          : yes(seen.dataReady);
  return [
    `${s.name}: ready-to-show нет уже ${passed} мс (запись ${o.n} из 2, страница ${s.page})`,
    `последний шаг: ${last ? `${last.what}, на ${last.at - s.from} мс` : 'загрузка не начата'}`,
    `страница загрузилась: ${yes(s.loaded)} (документ принят: ${yes(s.committed)}, загрузка идёт: ${typeof loading === 'string' ? loading : yes(loading)}, readyState: ${seen ? (seen.blank ? 'пустая страница' : seen.readyState) : silent})`,
    `отметка data-ready: ${mark}`,
    `кадров за 1 с: ${'v' in frames ? String(frames.v) : frames.no}`,
    `процесс страницы: ${s.gone ? `завершился (${s.gone})` : crashed === true ? 'упал' : `${pid}, ${seen ? 'отвечает' : silent}`}`,
    s.disk
      ? 'файлы страницы: с диска, мимо схемы'
      : `файлы схемы: запрошено ${mine.length}, без ответа ${open.length}${open.length ? ` (${open.slice(0, 5).join(', ')})` : ''}`,
    `сеть Chromium: ${'v' in network ? 'отвечает' : network.no}`,
    `другие процессы: ${others || 'нет'}`,
    `свободно памяти ${Math.round(os.freemem() / 1048576)} МБ`,
  ].join('; ');
}
