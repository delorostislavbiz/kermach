// The twin of sessions/agents.cjs on the new project page (docs/renderer-design.md §7.3): one Claude and one Codex tab from
// the "+" menu, on the fake agents, and the close of the window. The steps, their times and the launch are the session's;
// only the `run` of a step differs (twinProblems, ../next-pages.cjs).
'use strict';
const session = require('../sessions/agents.cjs');

/** The project window and its strip after the page has drawn it. */
async function projectWindow(h) {
  const w = await h.win(/^project:/);
  await h.next.wait(w, 'project.new-tab', '', 20000);
  return w;
}
const state = { made: [] };
/** A tab from the "+" menu item of testid `item`; its sid. */
async function addTab(h, item, what) {
  const w = await projectWindow(h);
  const before = await h.next.sids(w);
  await h.next.click(w, 'project.new-tab');
  await h.next.wait(w, item, '', 5000);
  await h.next.click(w, item);
  const sid = await h.waitFor(
    async () => (await h.next.sids(w)).find((s) => !before.includes(s) && !s.startsWith('-')),
    20000,
    what,
  );
  state.made.push(sid);
  // The fake agent prints its line once it runs: the tab is a running agent, not a failed start.
  await h.waitOutput(sid, 'ready', 1, 20000);
  return sid;
}

/** @type {Record<string, (h: any) => Promise<any>>} */
const run = {
  open: async (h) => {
    await projectWindow(h);
    await h.settle(1500, 15000);
    state.made = [];
  },
  claude: (h) => addTab(h, 'project.plus.claude', 'a Claude tab'),
  codex: (h) => addTab(h, 'project.plus.codex', 'a Codex tab'),
  'close-window': async (h) => {
    const w = await projectWindow(h);
    await h.next.click(w, 'project.close');
  },
};

module.exports = {
  ...session,
  pages: 'projects:next,project:next',
  launches: session.launches.map((launch) => ({
    ...launch,
    steps: launch.steps.map((step) => ({ ...step, run: run[step.name] })),
  })),
};
