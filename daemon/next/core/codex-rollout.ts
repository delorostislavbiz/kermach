// Pure core (plan 03 S7, step 5.12): OSC 9 of Codex — the end of a turn or a question — and the fallback that takes the
// number of the conversation from the rollout journals when SessionStart did not come (t777). Ported from `ownsOsc9`,
// `onOsc9`, `codexRollout` of the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers kept). No clock, no files: the
// journals are read by the shell and asked for through `look`, only when the rule comes to them, once per tab.
// Tests: test/unit/core/codex-rollout.test.mts; with real files — test/golden/scenarios/codex-rollout.test.mts.
import { broadcast, logLine, persist, type Command } from './commands.ts';
import { setState, type AgentModel } from './agent-state.ts';
import { CODEX_ASK, SETTLE_MS } from './state-rules.ts';
import { tabInfo, type TabView } from './tab-info.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * OSC 9 is a Codex notification (probe t26). The ConEmu forms "code;parameters" are not a notification: 9;4;… is progress, 9;9;path is a folder.
 * The end of a turn is the text of the answer: an answer such as "1572" is also the end of a turn (t580).
 */
export const ownsOsc9 = (agent: string, d: string): boolean => agent === 'codex' && !/^\d{1,2};/.test(d);

/** The first line of a rollout journal (`session_meta`), as far as the rule reads it. */
export interface RolloutMeta {
  readonly id: unknown;
  readonly timestamp: unknown;
  readonly cwd: unknown;
}

/** What the rules of OSC 9 read in a tab. */
export interface Osc9Tab extends AgentModel, TabView {
  /** The journals were looked through already: once per tab. */
  readonly codexLooked: boolean;
  /** When Enter was last sent, ms. */
  readonly enterAt: number;
}

export interface Osc9Look {
  /** The `session_meta` of the journals of today and yesterday that changed not before `from`, ms. */
  readonly rollouts: (from: number) => readonly RolloutMeta[];
  /** The numbers of Codex conversations of all tabs of the daemon. */
  readonly taken: () => ReadonlySet<unknown>;
  /** Two paths are one folder. */
  readonly same: (a: string, b: string) => boolean;
}

export interface Osc9Step {
  readonly patch: { -readonly [K in keyof AgentModel]?: AgentModel[K] } & { codexLooked?: boolean };
  /** The new `meta` of the description of the tab; undefined — it does not change. */
  readonly meta?: Record<string, unknown>;
  readonly actions: readonly Command[];
}

/** OSC 9 of the Codex of a tab: a question — waiting, anything else — the end of a turn. */
export function osc9Step(tab: Osc9Tab, d: string, now: number, look: Osc9Look): Osc9Step {
  const patch: Osc9Step['patch'] = { settleUntil: now + SETTLE_MS };
  let t: Osc9Tab = { ...tab, settleUntil: now + SETTLE_MS };
  const step = setState(t, CODEX_ASK.test(d) ? 'waiting' : 'done', 'osc9', now);
  t = { ...t, ...step.patch };
  Object.assign(patch, step.patch);
  const actions: Command[] = [...step.actions];
  const meta = t.desc.meta || {};
  // The first turn is over and there is no number — SessionStart did not come (t777): a fallback search in the conversation logs.
  // Once per tab.
  if (meta.codexSessionId || t.codexLooked || meta.kind !== 'codex') return { patch, actions };
  patch.codexLooked = true;
  // The number comes from the conversation log: the first session_meta line with the folder of the tab and a time not earlier than its start,
  // and a number that no other live tab holds. The log must change during the turn of the tab (t1057): its mtime is not earlier than the last
  // Enter (otherwise, the start of "working", otherwise, the start of the tab). So a Codex from another program in the same folder, which
  // finished its turn long ago, is not taken for its own.
  const since = Date.parse(t.desc.createdAt) - 2000;
  const turnFrom = Math.max(since, (t.enterAt || t.workingAt || 0) - 2000);
  const taken = look.taken();
  const found = look
    .rollouts(turnFrom)
    .filter(
      (p) =>
        UUID.test(String(p.id)) &&
        !taken.has(p.id) &&
        Date.parse(String(p.timestamp)) >= since &&
        look.same(String(p.cwd || ''), t.desc.cwd),
    )
    .map((p) => String(p.id));
  // Several fit (two tabs in one folder) — no number is set: a foreign number is worse than none.
  if (found.length !== 1) {
    actions.push(
      logLine(
        `вкладка ${t.sid}: SessionStart от Codex не пришёл после первого ответа; журналов разговора в ${t.desc.cwd} с её запуска: ${found.length} — номер не ставлю`,
      ),
    );
    return { patch, actions };
  }
  const sessionId = found[0]!;
  const next = { ...meta, codexSessionId: sessionId };
  actions.push(
    logLine(
      `вкладка ${t.sid}: разговор Codex ${meta.codexSessionId || 'нет'} → ${sessionId} (SessionStart не пришёл после первого ответа — номер из журнала разговора)`,
    ),
    persist(),
    broadcast({ ev: 'updated', session: tabInfo({ ...t, desc: { ...t.desc, meta: next } }) }),
  );
  return { patch, meta: next, actions };
}
