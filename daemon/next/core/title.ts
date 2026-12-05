// Pure core (plan 03 S7, step 5.8): what the tab does with its output before the screen — the title a program sets
// (OSC 0 or 2) as the topic of a Claude tab, and the first question of the console "who are you" (DA1), which the
// daemon answers. Ported from `onTitle` and `answerDa1` of the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers
// kept). No clock, no process, no screen.
// Tests: test/unit/core/title.test.mts; through the daemon — test/domain/tab.test.mts.
import { broadcast, persist, type Command } from './commands.ts';
import { DA1_QUERIES, TITLE_FRAME, TITLE_ICON } from './state-rules.ts';
import { tabInfo, type TabView } from './tab-info.ts';

export interface TitleStep {
  /** The new topic of the tab; undefined — it does not change. */
  readonly autoTitle?: string;
  readonly actions: readonly Command[];
}

const SAME: TitleStep = { actions: [] };

/**
 * Заголовок от программы (OSC 0 или 2). Claude пишет «<значок> <тема>»: ✳ ждёт, ◐◑ работает.
 * Берётся только заголовок со значком, и без значка: так отсеиваются имя программы и путь, которые ставят ConPTY и cmd,
 * и пустой заголовок при выходе. Значок меняется раз в секунду — updated уходит, только когда тема стала другой.
 */
export function topicStep(t: TabView & { readonly agent: string }, title: string): TitleStep {
  // Заголовок Codex и других агентов каталога — только для состояния (t86, t334).
  if (t.agent && t.agent !== 'claude') return SAME;
  // Кадр спиннера-брайля где угодно в заголовке — кадр анимации, а не тема (t333).
  if (TITLE_FRAME.test(title)) return SAME;
  const m = TITLE_ICON.exec(String(title).trim());
  if (!m || m[1] === t.desc.autoTitle) return SAME;
  const autoTitle = m[1]!;
  return {
    autoTitle,
    actions: [persist(), broadcast({ ev: 'updated', session: tabInfo({ ...t, desc: { ...t.desc, autoTitle } }) })],
  };
}

export interface Da1Step {
  /** The output without the question. */
  readonly out: string;
  /** The start of a question cut between two pieces of output: held until the next piece. */
  readonly tail: string;
  /** Until when the daemon still answers, ms; 0 — the question is not the daemon's any more. */
  readonly until: number;
  /** The question was there: the answer has to be written to the process. */
  readonly reply: boolean;
}

/**
 * Консоль при запуске спрашивает терминал «кто ты» (DA1) и до 3 с не пускает вывод программы, пока нет ответа.
 * Окна в этот момент может и не быть — отвечает демон. Вопрос из вывода вырезается: иначе окно ответит второй раз.
 * Только первый вопрос — его задаёт консоль; следующие задают программы, им отвечает окно.
 */
export function da1Step(tail: string, d: string, now: number, until: number): Da1Step {
  const t = tail + d;
  if (now > until) return { out: t, tail: '', until: 0, reply: false };
  for (let i = t.indexOf('\x1b'); i !== -1; i = t.indexOf('\x1b', i + 1)) {
    const q = DA1_QUERIES.find((x) => t.startsWith(x, i));
    if (q) return { out: t.slice(0, i) + t.slice(i + q.length), tail: '', until: 0, reply: true };
    // Вопрос разрезан между кусками вывода — начало придержать до следующего куска.
    const rest = t.slice(i);
    if (DA1_QUERIES.some((x) => x.length > rest.length && x.startsWith(rest)))
      return { out: t.slice(0, i), tail: rest, until, reply: false };
  }
  return { out: t, tail: '', until, reply: false };
}
