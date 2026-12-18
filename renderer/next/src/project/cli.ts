// `kermach tab list` and `kermach tab close` (t1052, t1099), from renderer/project-page.js `KermachTermTabs` and
// `KermachTermClose`: main calls the two functions of the window through executeJavaScript (plugins/browser/cli.js).
// - The list is the strip in its order, without the "Error" tab (its sid starts with "-"), then the tabs in the
//   background: the window does not draw them, but the command line sees and closes them (t1099).
// - A close asks no question: a live agent is refused with the words of the command, and with `force: true` (the
//   boolean, nothing else) it is closed. A page tab is not closed here; a sid the window does not have is told so.
// - The refusals are the words of the command, in one language, as on the legacy page and in cli.js. All have code 4.
// - What the window knows of its tabs comes from the page as the arguments of the mount, as for the read of a buffer.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Bridge } from '../adapter/bridge.ts';
import { RawBridge } from '../adapter/raw.ts';
import type { PluginTold } from '../plugins/places.ts';
import { agentKind } from './close.ts';

const Tab = Schema.Struct({
  sid: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  alive: Schema.Boolean,
  /** A page tab of a plugin, not a terminal. */
  page: Schema.Boolean,
});
const Hidden = Schema.Struct({ sid: Schema.String, kind: Schema.String, title: Schema.String });
export const Known = Schema.Struct({
  /** The tabs of the strip, in its order. */
  tabs: Schema.Array(Tab),
  /** The tabs in the background. */
  hidden: Schema.Array(Hidden),
});
export type Known = typeof Known.Type;

const named = (kind: string): string => (kind === 'shell' ? 'terminal' : kind);
const who = (kind: string, title: string): string =>
  kind === 'codex' ? 'Codex' : kind === 'claude' ? 'Claude' : title;

/** What `kermach tab list` prints. */
export const termTabs = (known: Known) => [
  ...known.tabs
    .filter((x) => !x.sid.startsWith('-'))
    .map((x) => ({
      sid: x.sid,
      kind: x.page ? x.kind : named(x.kind),
      title: x.title,
      alive: x.alive,
      page: x.page,
      agent: !x.page && x.alive && agentKind(x.kind),
      hidden: false,
    })),
  ...known.hidden.map((x) => ({
    sid: x.sid,
    kind: named(x.kind),
    title: x.title,
    alive: true,
    page: false,
    agent: agentKind(x.kind),
    hidden: true,
  })),
];

/** What the close asks of the page: `term:close` and the end of the tab in the strip; `left` is a tab of the background gone. */
export type Closer = {
  readonly close: (sid: string) => Promise<unknown>;
  readonly left: (sid: string) => void;
};
type Answer = { readonly ok: true; readonly title: string } | { readonly error: string; readonly code: 4 };
const errorOf = (r: unknown): string | null =>
  r && typeof r === 'object' && 'error' in r && (r as { error: unknown }).error
    ? String((r as { error: unknown }).error)
    : null;

/** The answer to main, and the close it asks for. `sid` and `force` are what the command was given, so they may be anything. */
export const closeOf = async (known: Known, io: Closer, sid: unknown, force: unknown): Promise<Answer> => {
  const x = typeof sid === 'string' ? known.tabs.find((t) => t.sid === sid) : undefined;
  const h = !x && typeof sid === 'string' ? known.hidden.find((t) => t.sid === sid) : undefined;
  if (h) {
    if (agentKind(h.kind) && force !== true)
      return {
        error: `«${h.title}» (скрыта): ${who(h.kind, h.title)} ещё работает — закрыть с остановкой: --force`,
        code: 4,
      };
    const failed = errorOf(await io.close(h.sid));
    if (failed) return { error: failed, code: 4 };
    io.left(h.sid);
    return { ok: true, title: h.title };
  }
  if (!x || x.sid.startsWith('-'))
    return {
      error: `нет вкладки ${String(sid).slice(0, 40)} в окне проекта — номера печатает kermach tab list`,
      code: 4,
    };
  if (x.page) return { error: 'это вкладка-страница, а не терминал — её закрывает человек', code: 4 };
  if (x.alive && agentKind(x.kind) && force !== true)
    return {
      error: `«${x.title}»: ${who(x.kind, x.title)} ещё работает — закрыть с остановкой: --force`,
      code: 4,
    };
  const failed = errorOf(await io.close(x.sid));
  if (failed) return { error: failed, code: 4 };
  return { ok: true, title: x.title };
};

type Window = typeof globalThis & {
  KermachTermTabs?: () => unknown;
  KermachTermClose?: (sid: unknown, force: unknown) => Promise<unknown>;
};

/** The two functions in the window, as long as the page lives. What the commands close goes back to the page as told. */
export const TermCli = Mount.makeStream('TermCli', { args: Known.fields }, (_node: HTMLElement, first, changes) =>
  Stream.callback<PluginTold, never, Bridge>((queue: Queue.Queue<PluginTold, Cause.Done>) =>
    Effect.gen(function* () {
      const raw = yield* RawBridge;
      let now: Known = first;
      const w = window as Window;
      const tabs = () => termTabs(now);
      const close = (sid: unknown, force: unknown) =>
        closeOf(
          now,
          {
            // The tab leaves the strip as with the close of a plugin (t705): without it the end of the program would only write "exited".
            close: async (s) => {
              const mine = now.tabs.some((t) => t.sid === s);
              if (mine) Queue.offerUnsafe(queue, { what: 'closing', sid: s });
              const r = await raw.term.close(s);
              const failed = errorOf(r);
              if (mine)
                Queue.offerUnsafe(queue, failed ? { what: 'kept', sid: s, text: failed } : { what: 'dropped', sid: s });
              return r;
            },
            left: (s) => void Queue.offerUnsafe(queue, { what: 'unbackground', sid: s }),
          },
          sid,
          force,
        );
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          w.KermachTermTabs = tabs;
          w.KermachTermClose = close;
        }),
        () =>
          Effect.sync(() => {
            if (w.KermachTermTabs === tabs) delete w.KermachTermTabs;
            if (w.KermachTermClose === close) delete w.KermachTermClose;
          }),
      );
      yield* changes.pipe(
        Stream.runForEach((next) => Effect.sync(() => void (now = next))),
        Effect.forkScoped,
      );
    }),
  ),
);
