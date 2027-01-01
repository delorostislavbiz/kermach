// The project windows' terminals: the Claude, Codex and Terminal tabs. The terminals themselves live in the daemon, and the window only shows them.
// A window connects to terminals by number (sid). Each window has its own "sid to disconnect" table; it is also used to pick the window
// for a terminal's output and for its exit. When a window closes, all its terminals are disconnected, and the terminals themselves keep working.
// The order of tabs and their description are in tabs\<project number>.json (main\tabs.js).
// A tab from the file without a live terminal (the computer was rebooted, or the daemon was stopped) is started again when the window opens:
// Claude gets claude --resume <conversation number>; if the conversation is not on disk, a new conversation with a line in the tab (t165).
// Codex gets codex resume <conversation number> (codexSessionId from SessionStart), and without a number, afresh; Terminal starts afresh in the project folder. A system agent (agent:<id>, t183) also starts afresh, without continuing a conversation;
// if it was turned off or removed from the system, the tab stays finished with a line saying why.
// Important: a project has one window (project-window.js), and this condition holds the whole scheme together. The daemon keeps one subscription per
// "client and terminal" pair (the subscribers of a terminal are kept by its screen, daemon/next/infra/Screen.ts and domain/TabShell.ts), and the main process is one client for the daemon.
// If two windows showed one terminal, the second connection would silently replace the first.
// The channels of the group terminals (contract/ipc/terminals.ts) go through main's IPC adapter (Migration 04 S6).
//
// Migration 04 S8 split this module by concern. It stays the facade with the same exports for the .js modules that require it:
// - terminals/launch-spec.ts: the command line of a tab from its kind, settings, permission mode, MCP servers and plugins,
//   pure: the machine comes in through its ports, and terminals/launch-live.ts gives the live ones;
// - terminals/tab-trust.ts: whether a tab may start in its folder, and the tabs of the file that wait for the answer;
// - terminals/mcp-files.ts: who holds each MCP servers file, and its deletion;
// - terminals/service.ts: open, restore (revive), read and write a tab, the plugin and automation openings;
// - terminals/agent-task.ts: a task typed into an agent tab, and the screen checks around it;
// - terminals/dispatch.ts: a window connected to a terminal, the first-list deadline, the state subscriptions;
// - terminals/tab-view.ts: what a window receives about a tab; terminals/conversations.ts: where the conversations are;
// - terminals/codex-install.ts: how Codex is started and which flags it knows; terminals/state.ts: the shared state;
// - terminals/handlers.ts: the daemon link, the daemon events to the windows and the logic of the channels of the group terminals;
// - ipc/terminals.ts: register, the wire of those channels (the sender check, the project, one handler call);
// - tabs.ts: the tab store (tabs\<project number>.json).
// The tab's kind, name, colour and icon are shared with the notification (sound.js, t645).
import { KINDS } from './tab-look.ts';
import { notices, exits } from './terminals/state.ts';
import { resumeIdOf } from './terminals/conversations.ts';
import { onState } from './terminals/dispatch.ts';
import {
  openAutoContinue,
  openCardInCopy,
  openLinkTerminal,
  projectTabs,
  openFromPlugin,
  readTab,
  startTrusted,
  writeTab,
} from './terminals/service.ts';
import { openAgentTask, taskTabsOf, showFromPlugin, hideFromPlugin } from './terminals/agent-task.ts';
import { register } from './ipc/terminals.ts';

/**
 * The agent's state in a tab (t13): a code from the daemon to a word on screen. One for the tabs, the side panel and the Projects window.
 * Empty means there is no state: an ordinary terminal, or an agent before its first question.
 */
export const STATE_WORDS = {
  working: 'работает',
  waiting: 'требует ответа',
  done: 'готов',
  error: 'ошибка',
  exited: 'завершён',
} as const;
/** For internal use, for check t89: how many entries are in exits. */
export const exitsSize = () => exits.size;
/** For internal use, for check t117: how many entries are in notices. */
export const noticesSize = () => notices.size;

export {
  register,
  KINDS,
  resumeIdOf,
  onState,
  openFromPlugin,
  openAutoContinue,
  openCardInCopy,
  openLinkTerminal,
  readTab,
  startTrusted,
  writeTab,
  projectTabs,
  openAgentTask,
  taskTabsOf,
  showFromPlugin,
  hideFromPlugin,
};
