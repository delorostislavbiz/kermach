// kermach-transcript session 3 `agents` (docs/main-design.md §7.3): one Claude and one Codex tab on the fake agents
// (test/transcripts/session.cjs fakeAgents; session.cjs refuses a PATH with a real one). The `create` frame records
// the launch command line, which the split of terminals.js in S8 must not change.
'use strict';
const path = require('path');

async function projectWindow(h) {
  const w = await h.win(/^project:/);
  await h.until(w, "!!document.getElementById('addClaude') && !!document.getElementById('newTab')");
  return w;
}
const state = { made: [] };
/** A tab from the "+" menu item `id`; its sid. */
async function addTab(h, id, what) {
  const w = await projectWindow(h);
  const before = await h.sids(w);
  await h.click(w, '#newTab');
  await h.until(w, "document.getElementById('adds').classList.contains('open')", 5000);
  await h.click(w, `#${id}`);
  const sid = await h.waitFor(
    async () => (await h.sids(w)).find((s) => !before.includes(s) && !s.startsWith('-')),
    20000,
    what,
  );
  state.made.push(sid);
  // The fake agent prints its line once it runs: the tab is a running agent, not a failed start.
  await h.waitOutput(sid, 'ready', 1, 20000);
  return sid;
}

module.exports = {
  name: 'agents',
  fixture: (base) => ({ projects: [path.join(base, 'projects', 'beta')] }),
  launches: [
    {
      args: (ctx) => ['--project', ctx.projects[0]],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            await projectWindow(h);
            await h.settle(1500, 15000);
            state.made = [];
          },
        },
        { name: 'claude', run: (h) => addTab(h, 'addClaude', 'a Claude tab') },
        { name: 'codex', run: (h) => addTab(h, 'addCodex', 'a Codex tab') },
        {
          name: 'close-window',
          ends: true,
          run: async (h) => {
            const w = await projectWindow(h);
            await h.click(w, '#close');
          },
        },
      ],
    },
  ],
};
