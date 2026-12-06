// Pure core (plan 03 S7, step 5.7): the cache warm of a Claude tab (t1826) — whether it is time, what keeps the warm
// from being sent, the mark at the ♨ icon, the warm turn. Ported from `mayWarm`, `warmBy`, `showWarm`, `missBox` of
// the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers kept). No clock, no timers, no process, no screen, no files:
// what has to be read — the bottom of the screen, its rows, the version of Claude — is asked through `look`, lazily and
// in the order the legacy code read it, only after every cheaper condition has passed.
// The frame of `updated` is finished here, at the point where the mark changes.
// Tests: test/unit/core/warm.test.mts; through the daemon — test/domain/warm.test.mts.
import { broadcast, logLine, startTimer, writePty, type Command } from './commands.ts';
import type { WarmTurn } from './agent-state.ts';
import { boxWhy, inputBox } from './input-box.ts';
import { WARM_MISS_LOG, WARM_TEXT, WARM_TURN_MS } from './state-rules.ts';
import { tabInfo, warmOn, type TabView } from './tab-info.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The mark at the ♨ icon (t2046): the last warm was sent, or why it was skipped. */
export interface WarmMark {
  readonly how: 'sent' | 'skip';
  readonly why: string;
  readonly at: number;
}

/** What the rules of the warm read in a tab. */
export interface WarmTab extends TabView {
  readonly warmLast: WarmMark | null;
  readonly sid: string;
  readonly agent: string;
  readonly ptyExited: boolean;
  /** The menu of an agent is on the screen. */
  readonly menu: boolean;
  /** Text typed into the input field without Enter. */
  readonly draft: boolean;
  /** The last real turn, input or wake-up, ms. */
  readonly humanAt: number;
  /** When the last warm was sent, ms. */
  readonly warmAt: number;
  /** The pause between warms and the limit of warming, ms. */
  readonly warmMs: number;
  readonly warmMaxMs: number;
  /** The limit of the warm has passed. */
  readonly warmOver: boolean;
  /** Why the last warm was skipped (said once). */
  readonly warmSkip: string;
  /** How many checks in a row found no input field. */
  readonly warmMiss: number;
  readonly warmTurn: WarmTurn | null;
  /** The generation of the process. */
  readonly gen: number;
}

/** What has to be read for a warm; each is asked at most once, and only when the rule comes to it. */
export interface WarmLook {
  /** What at the bottom of the screen is in the way: background tasks or the limit line; '' — nothing. */
  readonly block: () => string;
  /** The rows of the screen, for the input field of Claude. */
  readonly rows: () => readonly string[];
  /** The version of Claude: from the transcript, else from the screen; '' — unknown. */
  readonly version: () => string;
}

export interface WarmStep {
  readonly patch: {
    warmTurn?: WarmTurn | null;
    warmLast?: WarmMark | null;
    warmSkip?: string;
    warmMiss?: number;
    warmAt?: number;
    warmEnterGen?: number;
  };
  readonly actions: readonly Command[];
}

/**
 * Чей claude греть (t2029): 'tab' — вкладка Claude (хуки, номер разговора); 'hand' — claude, запущенный руками в
 * терминале (runs, t1858). У второго нет хуков и номера разговора.
 */
export const warmBy = (t: Pick<WarmTab, 'agent' | 'runs'>): 'tab' | 'hand' | '' => {
  if (t.agent === 'claude') return 'tab';
  return !t.agent && t.runs === 'claude' ? 'hand' : '';
};

/**
 * Пора ли греть (t1826, таймер демона). Только Claude в «готово», не спит, без набранного текста, меню, фоновых задач
 * и строки лимита. Вкладка Claude — с номером разговора. И вкладка Claude, и Claude, запущенный руками (t2029), —
 * только когда внизу пустое поле ввода (inputBox). Пауза — warmMs от позднего из настоящего хода, ввода и прошлого
 * прогрева.
 */
export function mayWarm(tab: WarmTab, now: number, look: WarmLook): WarmStep {
  let t = tab;
  const patch: WarmStep['patch'] = {};
  const actions: Command[] = [];
  const put = (p: WarmStep['patch']): void => {
    t = { ...t, ...p };
    Object.assign(patch, p);
  };
  // Отметка у значка ♨ (t2046): окнам — updated, только когда она поменялась. Повтор того же пропуска — молча.
  const show = (how: 'sent' | 'skip' | null, why = ''): void => {
    const was = t.warmLast;
    if (!how) {
      if (!was) return;
      put({ warmLast: null });
    } else {
      if (how === 'skip' && was && was.how === 'skip' && was.why === why) return;
      put({ warmLast: { how, why, at: now } });
    }
    actions.push(broadcast({ ev: 'updated', session: tabInfo(t) }));
  };
  const done = (): WarmStep => ({ patch, actions });

  if (t.warmTurn && now - t.warmTurn.at >= WARM_TURN_MS) {
    actions.push(logLine(`терминал ${t.sid}: ход прогрева идёт дольше ${WARM_TURN_MS / 1000} с — больше не прячу его`));
    put({ warmTurn: null });
  }
  const by = warmBy(t);
  const on = warmOn(t.desc);
  // Отметка у значка (t2046): прогрев выключен — снять; пропуск, после которого человек работал, — уже неправда.
  if (t.warmLast && (!on || (t.warmLast.how === 'skip' && t.humanAt > t.warmLast.at))) show(null);
  if (!on || t.warmTurn || t.life._tag !== 'running' || !by || t.state !== 'done' || t.menu || t.ptyExited) {
    // Срок прогрева вышел, а Claude всё ещё отвечает или ждёт ответа на вопрос (t2046) — только отметка.
    if (
      on &&
      by &&
      !t.warmTurn &&
      t.life._tag === 'running' &&
      !t.ptyExited &&
      (t.state === 'working' || t.state === 'waiting') &&
      now - Math.max(t.humanAt, t.warmAt) >= t.warmMs
    )
      show('skip', t.state === 'working' ? 'answer' : 'ask');
    return done();
  }
  const meta = t.desc.meta || {};
  if (by === 'tab' && !UUID.test(String(meta.claudeSessionId || ''))) return done();
  if (now - Math.max(t.humanAt, t.warmAt) < t.warmMs) return done();
  if (t.warmOver) {
    if (t.warmSkip !== 'предел') {
      put({ warmSkip: 'предел' });
      actions.push(logLine(`терминал ${t.sid}: прогрев — вышел предел ${t.warmMaxMs / 3600000} ч, больше не грею`));
    }
    show('skip', 'over');
    return done();
  }
  const block = t.draft ? '' : look.block();
  const rows = look.rows();
  const why = t.draft
    ? 'в поле набран текст без Enter'
    : block || (!inputBox(rows) ? 'внизу экрана нет пустого поля ввода Claude (вопрос, меню или оболочка)' : '');
  if (why) {
    if (t.warmSkip !== why) {
      put({ warmSkip: why });
      actions.push(logLine(`терминал ${t.sid}: прогрев пропущен — ${why}`));
    }
    const code = t.draft ? 'draft' : block ? (block.startsWith('на экране фоновые') ? 'tasks' : 'limit') : boxWhy(rows);
    show('skip', code);
    // Поле ввода не найдено несколько проверок подряд (t2046) — одна строка в журнал с версией Claude: программа не
    // знает, как поле рисует эта версия. Другой исход обнуляет счёт.
    if (code !== 'none') put({ warmMiss: 0 });
    else {
      put({ warmMiss: t.warmMiss + 1 });
      if (t.warmMiss === WARM_MISS_LOG) {
        const v = look.version();
        actions.push(
          logLine(
            `терминал ${t.sid}: прогрев — поле ввода Claude не найдено ${WARM_MISS_LOG} раза подряд; Claude ${v || '(версия неизвестна)'} — если поле на экране есть, правило inputBox не знает, как его рисует эта версия`,
          ),
        );
      }
    }
    return done();
  }
  put({ warmMiss: 0, warmSkip: '', warmAt: now });
  show('sent');
  put({ warmTurn: { at: now, hand: by === 'hand', busy: false } });
  actions.push(
    logLine(
      `терминал ${t.sid}: прогрев кеша, ${by === 'hand' ? 'claude запущен руками в терминале' : `разговор ${meta.claudeSessionId}`}`,
    ),
    // Строка и Enter отдельно, как typeLine: Claude принимает строку целиком. Мимо feed — это не ввод человека.
    writePty(WARM_TEXT),
  );
  put({ warmEnterGen: t.gen });
  // The Enter goes whatever happens to the mark `runs` in these 300 ms — on purpose, as in legacy
  // (docs/answers-03-r29.md §2). The text is in the input of Claude already. Without the Enter it would stay there:
  // the person would have to delete it or would send it with their own message. Clearing it instead could delete
  // what the person has just begun to type. The price is one small warm request in a window a person rarely hits.
  actions.push(startTimer('warm-enter', 300));
  return done();
}
