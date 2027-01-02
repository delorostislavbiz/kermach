// The twin of sessions/projects-window.cjs on both new pages (docs/renderer-design.md §7.2): add a folder, create
// a project, the groups, the view, a section, collapse, a copy of a project and its removal, "History" for a project
// without git. The project windows that `create` and `copy` open are on the new project page, and
// are closed by its own button.
'use strict';
const fs = require('fs');
const path = require('path');
const session = require('../sessions/projects-window.cjs');

async function projects(h) {
  const w = await h.win(/^projects$/);
  await h.next.wait(w, 'projects.new-group', '', 20000);
  await h.next.wait(w, 'projects.new-project', '', 20000);
  return w;
}
const row = (id) => `[data-id="${id}"]`;
const group = (gid) => `[data-gid="${gid}"]`;
/** The id of the project whose folder is `dir`. */
const idOf = (h, w, dir) => h.next.projectId(w, path.basename(dir));
/** The project window that a step has opened is closed again, after its own start-up calls. */
async function closeProject(h, ms) {
  const pw = await h.win(/^project:/, ms);
  await h.next.wait(pw, 'project.close', '', 20000);
  await h.settle(2200, 20000);
  await h.next.click(pw, 'project.close');
  await h.waitFor(() => !h.windows().some((n) => n.startsWith('project:')), 10000, 'the project window closed');
}
const on = (h, w, id, more, ms = 5000) =>
  h.until(w, `document.querySelector(${JSON.stringify(h.next.sel(id, more))}).classList.contains('on')`, ms);

/** @type {Record<string, (h: any, ctx: any) => Promise<void>>} */
const run = {
  open: async (h) => {
    await projects(h);
    await h.settle(1500, 15000);
  },
  create: async (h, ctx) => {
    const w = await projects(h);
    const dir = ctx.projects[2];
    await h.next.click(w, 'projects.new-project');
    await h.next.fillNewProject(w, { name: 'gamma', dir });
    await h.waitFor(() => idOf(h, w, dir), 10000, 'the row of gamma');
    await closeProject(h, 30000);
  },
  'group-add': async (h) => {
    const w = await projects(h);
    for (const name of ['first', 'second']) {
      await h.next.click(w, 'projects.new-group');
      // As in the session: the next group is added once the page's list after this one is answered.
      const listed = h.nextRecord(
        (r) => r.k === 'ipc' && r.win === 'projects' && r.ch === 'projects:list',
        10000,
        `the page's projects:list after the group ${name}`,
      );
      await h.next.fillDialog(w, name);
      await listed;
      await h.callsDone('projects', 'projects:list');
    }
    await h.next.column(w);
    await h.waitFor(async () => (await h.next.groups(w)).length === 2, 5000, 'two groups');
  },
  'group-rename': async (h) => {
    const w = await projects(h);
    await h.next.column(w);
    const [[gid]] = await h.next.groups(w);
    await h.next.menuOf(w, 'projects.side-item', group(gid), 'rename');
    await h.next.fillDialog(w, 'first-renamed');
    await h.waitFor(async () => (await h.next.groups(w))[0][1] === 'first-renamed', 5000, 'the group renamed');
  },
  'group-move': async (h) => {
    const w = await projects(h);
    await h.next.column(w);
    const [[gid]] = await h.next.groups(w);
    await h.next.menuOf(w, 'projects.side-item', group(gid), 'down');
    await h.waitFor(async () => (await h.next.groups(w))[1][0] === gid, 5000, 'the group one lower');
  },
  'group-place': async (h) => {
    const w = await projects(h);
    await h.next.column(w);
    const [[a], [b]] = await h.next.groups(w);
    await h.next.dragGroup(w, b, a);
    await h.waitFor(async () => (await h.next.groups(w))[0][0] === b, 5000, 'the dragged group first');
  },
  'project-to-group': async (h, ctx) => {
    const w = await projects(h);
    const id = await idOf(h, w, ctx.projects[1]);
    await h.next.menuOf(w, 'projects.row', row(id), 'move');
    const [[gid]] = await h.next.groups(w);
    await h.next.pick(w, `g:${gid}`);
    await h.next.wait(w, 'projects.group', `[data-key="${gid}"]`, 5000);
  },
  collapse: async (h) => {
    const w = await projects(h);
    const shut = `document.querySelector(${JSON.stringify(h.next.sel('projects.fold'))}).dataset.allShut`;
    await h.next.click(w, 'projects.fold');
    await h.until(w, `!!${shut}`, 5000);
    await h.next.click(w, 'projects.fold');
    await h.until(w, `!${shut}`, 5000);
  },
  mode: async (h) => {
    const w = await projects(h);
    for (const id of ['projects.view-tiles', 'projects.view-list']) {
      await h.next.click(w, id);
      await on(h, w, id, '');
    }
  },
  section: async (h) => {
    const w = await projects(h);
    await h.next.column(w);
    const [[gid]] = await h.next.groups(w);
    for (const more of [group(gid), '[data-sec="all"]']) {
      await h.next.column(w);
      await h.next.click(w, 'projects.side-item', more);
      await on(h, w, 'projects.side-item', more);
    }
  },
  'group-remove': async (h) => {
    const w = await projects(h);
    await h.next.column(w);
    const [[gid]] = await h.next.groups(w);
    await h.next.menuOf(w, 'projects.side-item', group(gid), 'remove');
    await h.next.dialogButton(w, 'ok');
    await h.waitFor(async () => (await h.next.groups(w)).length === 1, 5000, 'one group left');
  },
  copy: async (h, ctx) => {
    const w = await projects(h);
    const id = await idOf(h, w, ctx.projects[0]);
    await h.next.menuOf(w, 'projects.row', row(id), 'copy');
    await closeProject(h, 60000);
  },
  'remove-copy': async (h, ctx) => {
    const w = await projects(h);
    const copy = await h.waitFor(
      () => h.next.projectId(w, ctx.record ? '— copy' : 'копия'),
      10000,
      'the row of the copy',
    );
    await h.next.menuOf(w, 'projects.row', row(copy), 'removeCopy');
    await h.next.dialogButton(w, 'ok');
    await h.next.gone(w, 'projects.row', row(copy), 30000);
  },
  history: async (h, ctx) => {
    const w = await projects(h);
    const id = await idOf(h, w, ctx.projects[1]);
    await h.next.menuOf(w, 'projects.row', row(id), 'history');
    await h.next.dialogButton(w, 'ok');
    await h.waitFor(() => fs.existsSync(path.join(ctx.projects[1], '.git')), 30000, 'beta has history');
  },
  quit: async (h) => {
    const w = await projects(h);
    await h.next.click(w, 'projects.close');
  },
};
for (const i of [0, 1])
  run[`add-folder-${i + 1}`] = async (h, ctx) => {
    const w = await projects(h);
    const dir = ctx.projects[i];
    h.answerDialog({ canceled: false, filePaths: [dir] });
    await h.next.click(w, 'projects.add');
    // Cancelled, the dialog "Color, icon and name" leaves the project the name of its folder.
    await h.next.dialogButton(w, 'cancel');
    await h.waitFor(() => idOf(h, w, dir), 10000, `the row of ${dir}`);
  };

module.exports = {
  ...session,
  launches: session.launches.map((launch) => ({
    ...launch,
    steps: launch.steps.map((step) => ({ ...step, run: run[step.name] })),
  })),
};
