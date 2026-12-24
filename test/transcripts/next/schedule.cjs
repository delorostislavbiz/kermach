// The twin of sessions/schedule.cjs on both new pages (docs/renderer-design.md §7.2): the scheduling of automations end to
// end, against the fake schtasks of the session, never the real Task Scheduler. The window of the automations opens from the
// header of the new projects page. It is a page of the plugin itself, the same with either kind of page, so the calls in it
// are the session's own steps.
'use strict';
const session = require('../sessions/schedule.cjs');

/** The new projects window, its header drawn. */
async function projects(h) {
  const w = await h.win(/^projects$/);
  await h.next.wait(w, 'projects.automations', '', 20000);
  await h.next.wait(w, 'projects.close', '', 20000);
  return w;
}

/** @type {Record<string, (h: any) => Promise<void>>} */
const run = {
  open: async (h) => {
    await projects(h);
  },
  'automations-window': async (h) => {
    await h.next.click(await projects(h), 'projects.automations');
    // The window's own bridge and title bar, as the session waits for them.
    const w = await h.win(/^plugin:automations$/, 30000);
    await h.until(w, "!!window.auto && !!document.getElementById('close')", 30000);
    await h.settle(2500, 20000);
  },
  quit: async (h) => {
    await h.click(await h.win(/^plugin:automations$/), '#close');
    await h.waitFor(() => !h.windows().includes('plugin:automations'), 10000, 'automations closed');
    await h.next.click(await projects(h), 'projects.close');
  },
};

module.exports = {
  ...session,
  pages: 'projects:next,project:next',
  launches: session.launches.map((launch) => ({
    ...launch,
    steps: launch.steps.map((step) => ({ ...step, run: run[step.name] || step.run })),
  })),
};
