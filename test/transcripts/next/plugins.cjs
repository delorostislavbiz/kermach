// The twin of sessions/plugins.cjs on both new pages (docs/renderer-design.md §7.3): the built-in plugins switched off and
// on from "Settings" of the project window, all but `stream` and `themes` (plugins-calls.cjs PLUGINS says why;
// test/smoke/plugin-parts.cjs switches `stream`), the calls of the bridge, and the windows of three plugins opened from the
// header of the projects window. The windows of the plugins are pages of their own, the same with either kind of page, so their
// steps are the session's.
'use strict';
const session = require('../sessions/plugins.cjs');
const calls = require('../sessions/plugins-calls.cjs');

const projectWin = async (h) => {
  const w = await h.win(/^project:/);
  await h.next.wait(w, 'project.settings', '', 20000);
  await h.next.wait(w, 'project.close', '', 20000);
  return w;
};
const projectsWin = async (h) => {
  const w = await h.win(/^projects$/);
  await h.next.wait(w, 'projects.automations', '', 20000);
  await h.next.wait(w, 'projects.close', '', 20000);
  return w;
};
/** The element of a selector, for an expression in the page. The testid stays in `h.next.sel`: the test of the testids finds it there. */
const el = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const byName = (steps) => Object.fromEntries(steps.map((s) => [s.name, s.run]));

/** The steps in the project window. @type {Record<string, (h: any) => Promise<void>>} */
const project = {
  open: async (h) => {
    await projectWin(h);
    await h.settle(2500, 20000);
  },
  'settings-plugins': async (h) => {
    const w = await projectWin(h);
    await h.next.click(w, 'project.settings');
    await h.next.wait(w, 'settings.section', '[data-id="plg"]', 10000);
    await h.next.click(w, 'settings.section', '[data-id="plg"]');
    await h.next.wait(w, 'settings.plugin-switch', '', 10000);
  },
  'settings-close': async (h) => {
    const w = await projectWin(h);
    await h.next.dialogButton(w, 'cancel');
    await h.until(w, `!${el(h.next.sel('settings.section'))}`, 5000);
  },
  ...byName(calls.projectSteps(projectWin)),
  close: async (h) => {
    const w = await projectWin(h);
    await h.next.click(w, 'project.close');
  },
};
for (const id of calls.PLUGINS)
  for (const on of [false, true])
    project[`${id}-${on ? 'on' : 'off'}`] = async (h) => {
      const w = await projectWin(h);
      const at = `[data-id="${id}"]`;
      const box = el(h.next.sel('settings.plugin-switch', at));
      const was = await h.js(w, `${box} ? ${box}.ariaChecked === 'true' : null`);
      if (was === null) throw new Error(`no switch for the plugin ${id}`);
      // A thread that is stopped while its git runs makes main look at all processes; the older session waits too.
      if (!on) await h.threadsIdle();
      if (was !== on) await h.next.click(w, 'settings.plugin-switch', at);
      await h.until(w, `${box}.ariaChecked === '${on}'`, 5000);
    };

/** The steps in the projects window; those of the windows of the plugins are the session's. */
const projects = {
  open: async (h) => {
    await projectsWin(h);
  },
  ...byName(calls.projectsSteps(projectsWin)),
  quit: async (h) => {
    const w = await projectsWin(h);
    await h.next.click(w, 'projects.close');
  },
};
/** A window of a plugin by name, its page drawn (its own title bar with a close button), as in the session. */
const pluginWin = async (h, name) => {
  const w = await h.win(new RegExp(`^plugin:${name}$`), 30000);
  await h.until(w, "!!document.getElementById('close')", 30000);
};
const opens = (name, click) => {
  projects[`${name}-window`] = async (h) => {
    await click(h, await projectsWin(h));
    await pluginWin(h, name);
    await h.settle(2500, 20000);
  };
};
opens('automations', (h, w) => h.next.click(w, 'projects.automations'));
opens('tasks', (h, w) => h.next.click(w, 'projects.tasks'));
opens('dashboard', (h, w) => h.next.click(w, 'projects.dashboard'));

const runs = [project, projects];
module.exports = {
  ...session,
  launches: session.launches.map((launch, i) => ({
    ...launch,
    steps: launch.steps.map((step) => ({ ...step, run: runs[i][step.name] || step.run })),
  })),
};
