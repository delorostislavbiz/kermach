// @ts-check
// "History" for the "Projects" window (t1127): how many conversations of each project are "waiting for you", using the same selection as the badge of the "History" row
// in the project window (main.js waitCounts, t1117). The "Projects" window has no project, so this is a core part of the plugin behind plugin:call
// (docs/main-design.md §8.3), not its bridge part. The bridge holds the main part instance (plugin-bridge.js callOutside): there is one per app, and it shares
// the index thread with the project windows. The core registers it from "Projects" (main\projects-window.js).
// plugin.call('history', 'history:waits', fresh) returns { counts: { project number: N } } | { off: true } | { error }; the event plugin.on('history', 'changed')
// to the window that asked last means conversations or marks changed, so ask again.
const sender = require('../../dist/main/sender');
const settings = require('../../dist/main/settings');
const bridge = require('../../dist/main/plugin-bridge');

/** @type {{ dataDir: string, log: (m: string) => void } | null} */
let ctx = null;
/** @type {Electron.WebContents | null} */
let to = null;

/**
 * The handlers are registered once per process.
 * @param {{ dataDir: string, log: (m: string) => void }} c
 * @param {() => Promise<any[]>} sessions live daemon terminals of all projects (list), for the "running in a tab" mark
 */
function register(c, sessions) {
  if (ctx) return;
  ctx = c;
  const hooks = {
    send: (/** @type {string} */ event) => { if (event === 'changed' && to && !to.isDestroyed()) require('../../dist/main/ipc/adapter').emit(to, 'plugin:event', { id: 'history', event: 'changed', payload: undefined }); },
    // The same fields as for a tab from terminals.js pick: live.tabsRunning reads the conversation number and the state.
    terminals: async () => {
      try {
        const all = await sessions();
        return { tabs: all.map((s) => ({ sid: s.sid, state: String(s.state || ''), claudeSessionId: s.meta && s.meta.claudeSessionId, codexSessionId: s.meta && s.meta.codexSessionId,
          pid: s.pid, resumeId: require('../../dist/main/terminals').resumeIdOf(s.meta) || undefined })) }; // t1194: grok and agy
      } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    },
  };
  // The bridge checks the sender by the old channel name (sender.allowed(e, 'history:waits')) before handle.
  bridge.registerCore('history', { cmds: ['history:waits'], handle: async (_cmd, [fresh], from) => {
    // If the plugin is turned off in "Settings", there are no badges.
    if (!settings.pluginOn('history', true)) return { off: true };
    to = from.webContents;
    return bridge.callOutside('history', 'waitCounts', [{ fresh: !!fresh }], hooks, /** @type {any} */ (ctx));
  } });
}

module.exports = { register };
