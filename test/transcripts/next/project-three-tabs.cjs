// The twin of sessions/project-three-tabs.cjs on the new project page (docs/renderer-design.md §7.3): one project, three
// shell tabs from the "+" menu, `echo <marker>` in each, rename, reorder, hide and show, close a tab, close the window,
// and a second launch where the tabs come back. The steps, their times and the launches are the session's; only the `run`
// of a step differs (twinProblems, ../next-pages.cjs).
'use strict';
const session = require('../sessions/project-three-tabs.cjs');

const marker = (i) => `kermach-transcript-mark-${i}`;
/** The project window and its strip after the page has drawn it. */
async function projectWindow(h) {
  const w = await h.win(/^project:/);
  await h.next.wait(w, 'project.new-tab', '', 20000);
  await h.next.wait(w, 'project.plus', '', 20000);
  return w;
}
const strip = (h, w) => h.next.sids(w);
const state = { made: [] };

/** @type {Record<string, (h: any) => Promise<void>>} */
const run = {
  open: async (h) => {
    const w = await projectWindow(h);
    await h.settle(1500, 15000);
    state.made = [];
    const now = await strip(h, w);
    if (now.length) throw new Error(`a new project window has tabs already: ${now.join(', ')}`);
  },
  reopen: async (h) => {
    const w = await projectWindow(h);
    await h.waitFor(async () => (await strip(h, w)).length === 2, 20000, 'two tabs back');
  },
  quit: async (h) => {
    const w = await projectWindow(h);
    await h.next.click(w, 'project.close');
  },
  rename: async (h) => {
    const w = await projectWindow(h);
    await h.next.tabMenu(w, state.made[0], 'rename');
    await h.next.fillDialog(w, 'renamed-one');
  },
  reorder: async (h) => {
    const w = await projectWindow(h);
    const [a, , c] = state.made;
    if (!(await h.next.drag(w, c, a))) throw new Error('the tabs to drag are not on the screen of the page');
    await h.waitFor(async () => (await strip(h, w))[0] === c, 5000, 'tab 3 first in the strip');
  },
  hide: async (h) => {
    const w = await projectWindow(h);
    const b = state.made[1];
    await h.next.tabMenu(w, b, 'hide');
    await h.waitFor(async () => !(await strip(h, w)).includes(b), 10000, 'tab 2 out of the strip');
    await h.until(w, `!document.querySelector(${JSON.stringify(h.next.sel('project.bg'))}).hidden`, 5000);
  },
  show: async (h) => {
    const w = await projectWindow(h);
    const b = state.made[1];
    await h.next.click(w, 'project.bg');
    await h.next.wait(w, 'project.bg.item', `[data-sid="${b}"]`, 5000);
    await h.next.click(w, 'project.bg.item', `[data-sid="${b}"]`);
    await h.waitFor(async () => (await strip(h, w)).includes(b), 10000, 'tab 2 back in the strip');
  },
  'close-tab': async (h) => {
    const w = await projectWindow(h);
    const b = state.made[1];
    await h.next.click(w, 'project.tab', `[data-sid="${b}"] [data-testid="project.tab-close"]`);
    await h.waitFor(async () => !(await strip(h, w)).includes(b), 10000, 'tab 2 closed');
  },
  'close-window': async (h) => {
    const w = await projectWindow(h);
    await h.next.click(w, 'project.close');
  },
};
for (const i of [1, 2, 3]) {
  run[`tab-${i}`] = async (h) => {
    const w = await projectWindow(h);
    const before = await strip(h, w);
    await h.next.click(w, 'project.new-tab');
    await h.next.wait(w, 'project.plus.shell', '', 5000);
    await h.next.click(w, 'project.plus.shell');
    const sid = await h.waitFor(
      async () => (await strip(h, w)).find((s) => !before.includes(s) && !s.startsWith('-')),
      20000,
      `shell tab ${i}`,
    );
    state.made.push(sid);
  };
  run[`echo-${i}`] = async (h) => {
    const w = await projectWindow(h);
    const sid = state.made[i - 1];
    await h.next.click(w, 'project.tab', `[data-sid="${sid}"]`);
    await h.waitOutput(sid, '>', 1, 20000);
    const pane = JSON.stringify(`${h.next.sel('project.pane')}[data-sid="${sid}"]`);
    await h.until(
      w,
      `(() => { const p = document.querySelector(${pane}); const t = p && p.classList.contains('on') && p.querySelector('.xterm-helper-textarea'); if (!t) return false; t.focus(); return document.activeElement === t; })()`,
      10000,
    );
    await h.type(w, `echo ${marker(i)}\r`);
    await h.waitOutput(sid, marker(i), 2, 20000);
  };
}

module.exports = {
  ...session,
  launches: session.launches.map((launch) => ({
    ...launch,
    steps: launch.steps.map((step) => ({ ...step, run: run[step.name] })),
  })),
};
