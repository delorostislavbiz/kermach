// kermach-transcript probe (not a baseline session of §7.3; run by test/transcripts/probe-plugin-window.cjs): what a
// plugin's own window reaches after S5 moved its preload behind plugin:call (docs/main-design.md §8.3, "a plugin's own
// window: only its own id"). The "Tasks" window, opened from the Projects window's button and hidden like every window
// of the harness, is opened again (its pick event behind plugin:event, docs/main-design.md §8.3), gets the raw preload of crooked-ipc (test/transcripts/raw-preload.cjs) on the app's session and is
// loaded again; then it sends plugin:call with its own command, another plugin's own command, another core part's
// command, a bridge plugin's command, and the three pluginWin:* channels (the last one closes it).
'use strict';
const path = require('path');

const results = {};

/** The calls of the raw page, each answered as raw-preload.cjs wraps it ({ answer } or { threw }). */
const calls = `(async () => {
  const call = (id, cmd) => window.rawIpc.invoke('plugin:call', [id, cmd, []]);
  return {
    own: await call('tasks', 'tasks:list'),
    otherOwn: await call('automations', 'auto:list'),
    otherCore: await call('tasks', 'tasks:summary'),
    bridge: await call('git', 'status'),
    look: window.rawIpc.sendSync('pluginWin:look', []),
    dict: window.rawIpc.sendSync('pluginWin:dict', []),
  };
})()`;

const projectsWin = async (h) => {
  const w = await h.win(/^projects$/);
  await h.until(w, "!!document.getElementById('navTasks') && !!document.getElementById('close')");
  return w;
};

module.exports = {
  name: 'probe-plugin-window',
  results,
  fixture: (base) => ({ projects: [path.join(base, 'projects', 'probe')] }),
  launches: [
    {
      args: () => [],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            await projectsWin(h);
          },
        },
        {
          name: 'tasks-window',
          max: 60000,
          run: async (h) => {
            const p = await projectsWin(h);
            await h.click(p, '#navTasks');
            const w = await h.win(/^plugin:tasks$/, 30000);
            await h.until(w, "!!document.getElementById('close')", 30000);
            await h.settle(1000, 10000);
          },
        },
        {
          // The window is open and is opened again from the Projects window: main sends it the pick event
          // (plugins/tasks/app.js open), its own preload gives it to the page's onPick, and the page loads the list.
          name: 'pick',
          max: 60000,
          run: async (h) => {
            const p = await projectsWin(h);
            await h.click(p, '#navTasks');
            await h.settle(1000, 10000);
          },
        },
        {
          name: 'raw',
          max: 60000,
          run: async (h) => {
            const w = await h.win(/^plugin:tasks$/, 30000);
            const { session } = require('electron');
            session.defaultSession.registerPreloadScript({
              type: 'frame',
              id: 'kermach-transcript-raw',
              filePath: path.join(__dirname, '..', 'raw-preload.cjs'),
            });
            w.reload();
            await h.until(w, "!!window.rawIpc && !!document.getElementById('close')", 30000);
            await h.settle(1000, 10000);
          },
        },
        {
          name: 'calls',
          max: 60000,
          run: async (h) => {
            const w = await h.win(/^plugin:tasks$/);
            Object.assign(results, await h.js(w, calls));
          },
        },
        {
          // pluginWin:win from the window itself: its own check lets it through and the window closes.
          name: 'close',
          max: 30000,
          run: async (h) => {
            const w = await h.win(/^plugin:tasks$/);
            await h.js(w, `window.rawIpc.send('pluginWin:win', ['close']), true`);
            await h.waitFor(() => !h.windows().includes('plugin:tasks'), 10000, 'plugin:tasks closed');
            results.closed = true;
          },
        },
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const w = await projectsWin(h);
            await h.click(w, '#close');
          },
        },
      ],
    },
  ],
};
