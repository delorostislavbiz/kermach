// The host of the browser's window part (docs/renderer-design.md §6.4, request 16б of S7), from renderer/project-page.js
// `w.KermachBrowser({ ... })` (:2745-2788): plugins/browser/window.js gets a richer host than the other built-in plugins,
// and its own code (B1–B13) does not change.
// - The members are those of the legacy host, word for word: `caps`, `call`, `on`, `icons`, the page tabs and the items of
//   "+" (`host.pages` of the others, the legacy `pageApi`), `agentTarget`, `tabKey`, `pastePath`, `pasteText`, `agents`,
//   `newAgent`, `onChange`, `log`.
// - `on` is not kept by the activation: the browser keeps the unsubscribes of `host.on` itself and removes them when it
//   is turned off (t195). The caps are kept, as the legacy `makeCaps('browser', false)`.
// - The journal lines are the legacy ones: the browser writes with its own prefix «браузер:».
// - The loader (loader.ts) puts the tag in and starts the browser once the settings came (t188).
import type { Raw } from '../adapter/raw.ts';
import { withTrust } from '../shared/trust-host.ts';
import { makeCaps } from './caps.ts';
import type { Activation, HostPage } from './host.ts';

/** The address of the browser's window part under the program's scheme; it has no plugin.json, so plugins:list never lists it. */
export const BROWSER_URL = 'kermach-app://app/plugins/browser/window.js';

/** A key of a page tab of the browser that the window does (keys.js `tab`): its close, the walk and the steps. */
export type BrowserKey = 'close' | 'recent' | 'up' | 'cancel' | 'next' | 'prev';

/** What the browser needs of the window besides the host of the others. */
export type BrowserWindow = {
  /** The live agent tabs that understand images (`pics`), in strip order (t1474). */
  readonly agents: () => readonly { readonly sid: string; readonly title: string }[];
  /** The tabs the person showed, the latest last. */
  readonly recent: () => readonly string[];
  /** The agent the person was shown last, '' none; it may have ended. */
  readonly agent: () => string;
  /** The tab on the screen. */
  readonly active: () => string;
  /** A key of a page tab; `sid` is the tab that sent it, '' the one on the screen. */
  readonly tabKey: (kind: BrowserKey, shift: boolean, sid: string) => void;
  /** The screen of a tab, as `kermach tab buffer` reads it (terminal/buffer.ts); null while there is none. */
  readonly buffer: (
    sid: string,
  ) => Promise<{ readonly ok?: boolean; readonly lines?: readonly { text: string }[] } | null>;
  /** Main refused the agent of `newAgent`: the window shows its "Error" tab, as for the person's "+" (t1211). */
  readonly failed: (kind: string, text: string) => void;
  /** window.Icons of the page (shared/globals.ts). */
  readonly icons: () => unknown;
};

/** The agent input line on screen (t1474): ">" for Claude Code, "❯" and "›" for Codex. */
const READY_RE = /^\s*[│┃|]?\s*[>❯›](\s|$)/;
/** The folder trust question at startup: a paste would answer it. */
const TRUST_RE = /trust (this|the) folder|do you trust|доверя/i;
const KEYS: readonly string[] = ['close', 'recent', 'up', 'cancel', 'next', 'prev'];

/**
 * Where a snapshot and a chosen element go (t38, t39): the tab on the screen, if it is an agent; otherwise the agent shown
 * last (`last`; one that Ctrl+Tab only passed is not, divergence: D-060); otherwise the most recent agent; otherwise the first
 * agent in the strip.
 */
export const agentTargetOf = (
  agents: readonly { readonly sid: string }[],
  recent: readonly string[],
  active: string,
  last: string,
): string => {
  const agent = (sid: string) => agents.some((a) => a.sid === sid);
  if (agent(active)) return active;
  if (agent(last)) return last;
  for (const sid of [...recent].reverse()) if (agent(sid)) return sid;
  return agents[0]?.sid ?? '';
};

/** The host of one activation of the browser. */
export const browserHost = (raw: Raw, page: HostPage, win: BrowserWindow, act: Activation, wait = 500) => {
  const live = (sid: string) => page.terminals().some((x) => x.sid === sid && x.alive);
  const paste = async (sid: string, text: string, mode: 'path' | 'text') => {
    if (!live(sid)) return false;
    return !!(await raw.term.paste(sid, String(text), mode).catch(() => false));
  };
  /**
   * The agent in a new tab is ready to take a paste (t1474): it is an agent, its input line is on the screen, and the screen
   * has not changed for 1.5 s. A paste during the start is lost (Orca 1.4.241). False when the tab went, or after `ms`.
   */
  const agentReady = async (sid: string, ms = 120000) => {
    let last = '';
    let same = 0;
    let seen = false;
    for (const end = Date.now() + ms; Date.now() < end;) {
      await new Promise((r) => setTimeout(r, wait));
      const tab = page.terminals().find((x) => x.sid === sid);
      // The new tab comes to the page with the next render: until then it is not gone.
      if (!tab) {
        if (seen) return false;
        continue;
      }
      seen = true;
      if (!tab.alive) return false;
      if (!win.agents().some((a) => a.sid === sid)) continue;
      const b = await win.buffer(sid).catch(() => null);
      if (!b || !b.ok || !b.lines) continue;
      const text = b.lines.map((l) => l.text).join('\n');
      if (text === last) same++;
      else {
        same = 0;
        last = text;
      }
      if (same >= 3 && !TRUST_RE.test(text) && b.lines.some((l) => READY_RE.test(l.text))) return true;
    }
    return false;
  };
  return {
    caps: makeCaps(raw, page, act.keep),
    call: (cmd: string, ...args: unknown[]) => raw.plugin.call('browser', cmd, ...(args as never[])),
    on: (event: string, cb: (payload: unknown) => void) => raw.plugin.on('browser', event, cb),
    icons: win.icons(),
    ...page.pages,
    agentTarget: () => agentTargetOf(win.agents(), win.recent(), win.active(), win.agent()),
    // 'close' closes the tab whose page sent the key, not the one on the screen: in a layout they may be in different parts.
    tabKey: (kind: string, shift: boolean, sid?: string) => {
      if (KEYS.includes(kind)) win.tabKey(kind as BrowserKey, !!shift, sid || '');
    },
    /** An image path goes into the agent's terminal inside a bracketed paste; Enter is not pressed. Main checks the agent. */
    pastePath: (sid: string, file: string) => paste(sid, file, 'path'),
    /** An element's description (t39) goes into the agent's terminal inside a bracketed paste; Enter is not pressed. */
    pasteText: (sid: string, text: string) => paste(sid, text, 'text'),
    agents: () => win.agents().map(({ sid, title }) => ({ sid, title })),
    /**
     * "New Claude Code" and "New Codex" of the annotations (t1474) open an agent tab, as the person's "+" does (`human`), and
     * answer its sid once it is ready to take a paste; '' otherwise.
     */
    newAgent: async (kind: string) => {
      if (kind !== 'claude' && kind !== 'codex') return '';
      const r = (await withTrust(() => page.openTab(kind, { human: true }, true))) as {
        error?: string;
        session?: { sid?: unknown };
      };
      if (r && r.error) win.failed(kind, String(r.error));
      const sid = r && !r.error && r.session ? String(r.session.sid) : '';
      if (!sid) return '';
      return (await agentReady(sid)) ? sid : '';
    },
    /** The tabs changed: an agent opened, closed or exited. */
    onChange: (cb: () => void) => {
      if (typeof cb === 'function') act.watch(cb);
    },
    log: (m: string) => raw.log(`браузер: ${m}`),
  };
};
