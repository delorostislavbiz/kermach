// kermach-transcript session 5 `projects-window` (docs/main-design.md §7.3): the Projects window's own controls —
// add a folder and create a project (the open dialog answered by the session's script), groups (add, rename, move,
// place by dragging in the left column, remove), the view mode, a section, collapse; a copy of a project in a temp
// git repository (git worktree) and its removal; "History" turned on for a project without git.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

/** A git with the run's home and no system or global settings; fixed dates, so the commit is the same every run. */
function git(cwd, home, args) {
  fs.writeFileSync(path.join(home, '.gitconfig-transcript'), '');
  execFileSync(
    'git',
    [
      '-c',
      'user.name=transcript',
      '-c',
      'user.email=transcript@example.invalid',
      '-c',
      'init.defaultBranch=main',
      ...args,
    ],
    {
      cwd,
      windowsHide: true,
      stdio: 'ignore',
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        HOME: home,
        USERPROFILE: home,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig-transcript'),
        GIT_AUTHOR_DATE: '2026-11-27T12:00:00Z',
        GIT_COMMITTER_DATE: '2026-11-27T12:00:00Z',
      },
    },
  );
}

async function projects(h) {
  const w = await h.win(/^projects$/);
  await h.until(w, "!!document.getElementById('newGroup') && !!document.getElementById('newProj')");
  return w;
}
/** The row (or tile) of the project whose folder is `dir`, by the page's own list. */
const rowOf = (dir) =>
  `[...document.querySelectorAll('#list .row[data-id], #list .tile[data-id]')].find((e) => (e.getAttribute('title') || e.textContent || '').includes(${JSON.stringify(path.basename(dir))}))`;
/** The id of a project as the page knows it (its row's data-id). */
const idOf = (h, w, dir) => h.js(w, `(() => { const e = ${rowOf(dir)}; return e ? e.dataset.id : ''; })()`);
/** The groups of the left column, in its order: [gid, name]. */
const groups = (h, w) =>
  h.js(
    w,
    `[...document.querySelectorAll('#secList .si[data-gid]')].map((e) => [e.dataset.gid, e.querySelector('.nm').textContent])`,
  );
/** The left column is open. */
async function column(h, w) {
  const open = await h.js(
    w,
    "document.body.classList.contains('secsOpen') || getComputedStyle(document.getElementById('secs')).display !== 'none' && document.getElementById('secs').getBoundingClientRect().width > 0",
  );
  if (!open) await h.click(w, '#secBtn');
  await h.until(w, "document.getElementById('secs').getBoundingClientRect().width > 0", 5000);
}

/** Every step of the launch settles after WAITS_MS and a margin. */
const withQuiet = (steps) => steps.map((s) => ({ quiet: 2200, ...s }));

module.exports = {
  name: 'projects-window',
  fixture: (base) => ({
    projects: [
      path.join(base, 'projects', 'alpha'),
      path.join(base, 'projects', 'beta'),
      path.join(base, 'projects', 'gamma'),
    ],
    prepare: ({ home, projects: [alpha] }) => {
      fs.writeFileSync(path.join(alpha, 'README.md'), '# alpha\n');
      git(alpha, home, ['init', '-q']);
      git(alpha, home, ['add', 'README.md']);
      git(alpha, home, ['commit', '-q', '-m', 'first']);
    },
  }),
  launches: [
    {
      args: () => [],
      // A change of the projects or the settings asks the page for its "waiting" icons again after WAITS_MS (1.5 s,
      // renderer/projects-page.js:533): a step settles after a longer quiet than that, so the call falls in its step.
      steps: withQuiet([
        {
          name: 'open',
          run: async (h) => {
            await projects(h);
            await h.settle(1500, 15000);
          },
        },
        ...[0, 1].map((i) => ({
          name: `add-folder-${i + 1}`,
          run: async (h, ctx) => {
            const w = await projects(h);
            const dir = ctx.projects[i];
            h.answerDialog({ canceled: false, filePaths: [dir] });
            await h.click(w, '#add');
            // A just added folder gets the "Colour, icon and name" dialog; cancelled, it keeps the folder's name.
            await h.dialogButton(w, '.cancel');
            await h.waitFor(() => idOf(h, w, dir), 10000, `the row of ${dir}`);
          },
        })),
        {
          name: 'create',
          run: async (h, ctx) => {
            const w = await projects(h);
            await h.click(w, '#newProj');
            await h.until(w, "!!document.querySelector('.dlg.np .nm')", 5000);
            await h.js(
              w,
              `(() => { const d = document.querySelector('.dlg.np'); const nm = d.querySelector('.nm'); nm.value = 'gamma'; nm.dispatchEvent(new Event('input', { bubbles: true })); const dir = d.querySelector('.dir'); dir.value = ${JSON.stringify(ctx.projects[2])}; dir.dispatchEvent(new Event('input', { bubbles: true })); const g = d.querySelector('.git'); if (g.checked) g.click(); d.querySelector('.btns .ok').click(); })()`,
            );
            await h.until(w, "!document.querySelector('.dlg.np')", 15000);
            await h.waitFor(() => idOf(h, w, ctx.projects[2]), 10000, 'the row of gamma');
            // Creating opens the project's window: it is closed again, the session stays in the Projects window.
            const pw = await h.win(/^project:/);
            await h.until(pw, "!!document.getElementById('close')");
            // The new window's own start-up calls all land before it is closed (its page settled).
            await h.settle(2200, 20000);
            await h.click(pw, '#close');
            await h.waitFor(
              () => !h.windows().some((n) => n.startsWith('project:')),
              10000,
              'the project window closed',
            );
          },
        },
        {
          name: 'group-add',
          run: async (h) => {
            const w = await projects(h);
            for (const name of ['first', 'second']) {
              await h.click(w, '#newGroup');
              // The page draws the group from its own projects:list after groupAdd (renderer/projects-page.js
              // newGroup, and refreshSoon on projects:changed). Main reads the groups for that answer only after the
              // daemon's `list` (main/projects-window.ts counts), so a group added before the daemon answered is in
              // it: the next group is added once the page's calls of projects:list are answered (seen on CI, #92).
              const listed = h.nextRecord(
                (r) => r.k === 'ipc' && r.win === 'projects' && r.ch === 'projects:list',
                10000,
                `the page's projects:list after the group ${name}`,
              );
              await h.fillDialog(w, name);
              await listed;
              await h.callsDone('projects', 'projects:list');
            }
            await column(h, w);
            await h.waitFor(async () => (await groups(h, w)).length === 2, 5000, 'two groups');
          },
        },
        {
          name: 'group-rename',
          run: async (h) => {
            const w = await projects(h);
            await column(h, w);
            const [[gid]] = await groups(h, w);
            await h.menuOf(w, `#secList .si[data-gid="${gid}"]`, 'rename');
            await h.fillDialog(w, 'first-renamed');
            await h.waitFor(async () => (await groups(h, w))[0][1] === 'first-renamed', 5000, 'the group renamed');
          },
        },
        {
          name: 'group-move',
          run: async (h) => {
            const w = await projects(h);
            await column(h, w);
            const [[gid]] = await groups(h, w);
            await h.menuOf(w, `#secList .si[data-gid="${gid}"]`, 'down');
            await h.waitFor(async () => (await groups(h, w))[1][0] === gid, 5000, 'the group one lower');
          },
        },
        {
          name: 'group-place',
          run: async (h) => {
            const w = await projects(h);
            await column(h, w);
            const [[a], [b]] = await groups(h, w);
            // A drag in the column: the page listens to mousedown on the row and mousemove / mouseup on the document.
            await h.js(
              w,
              `(async () => {
                const q = (g) => document.querySelector('#secList .si[data-gid="' + g + '"]');
                const ra = q(${JSON.stringify(b)}).getBoundingClientRect();
                const rb = q(${JSON.stringify(a)}).getBoundingClientRect();
                const from = [ra.left + 20, ra.top + ra.height / 2];
                const to = [rb.left + 20, rb.top + rb.height / 2];
                q(${JSON.stringify(b)}).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: from[0], clientY: from[1], button: 0, buttons: 1 }));
                for (let i = 1; i <= 6; i++) { document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: from[0] + ((to[0] - from[0]) * i) / 6, clientY: from[1] + ((to[1] - from[1]) * i) / 6, buttons: 1 })); await new Promise((r) => setTimeout(r, 30)); }
                document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: to[0], clientY: to[1], button: 0, buttons: 0 }));
              })()`,
            );
            await h.waitFor(async () => (await groups(h, w))[0][0] === b, 5000, 'the dragged group first');
          },
        },
        {
          name: 'project-to-group',
          run: async (h, ctx) => {
            const w = await projects(h);
            const id = await idOf(h, w, ctx.projects[1]);
            await h.menuOf(w, `#list [data-id="${id}"]`, 'move');
            const [[gid]] = await groups(h, w);
            await h.until(w, `!!document.querySelector('.dlg-menu .item[data-id="g:${gid}"]')`, 5000);
            await h.click(w, `.dlg-menu .item[data-id="g:${gid}"]`);
            await h.until(w, `!!document.querySelector('#list .group[data-key="${gid}"]')`, 5000);
          },
        },
        {
          name: 'collapse',
          run: async (h) => {
            const w = await projects(h);
            await h.click(w, '#fold');
            await h.until(w, "!!document.getElementById('fold').dataset.allShut", 5000);
            await h.click(w, '#fold');
            await h.until(w, "!document.getElementById('fold').dataset.allShut", 5000);
          },
        },
        {
          name: 'mode',
          run: async (h) => {
            const w = await projects(h);
            await h.click(w, '#vTiles');
            await h.until(w, "document.getElementById('vTiles').classList.contains('on')", 5000);
            await h.click(w, '#vList');
            await h.until(w, "document.getElementById('vList').classList.contains('on')", 5000);
          },
        },
        {
          name: 'section',
          run: async (h) => {
            const w = await projects(h);
            await column(h, w);
            const [[gid]] = await groups(h, w);
            await h.click(w, `#secList .si[data-gid="${gid}"]`);
            await h.until(
              w,
              `document.querySelector('#secList .si[data-gid="${gid}"]').classList.contains('on')`,
              5000,
            );
            await column(h, w);
            await h.click(w, '#secList .si[data-sec="all"]');
            await h.until(w, `document.querySelector('#secList .si[data-sec="all"]').classList.contains('on')`, 5000);
          },
        },
        {
          name: 'group-remove',
          run: async (h) => {
            const w = await projects(h);
            await column(h, w);
            const [[gid]] = await groups(h, w);
            await h.menuOf(w, `#secList .si[data-gid="${gid}"]`, 'remove');
            await h.dialogButton(w, '.yes');
            await h.waitFor(async () => (await groups(h, w)).length === 1, 5000, 'one group left');
          },
        },
        {
          name: 'copy',
          run: async (h, ctx) => {
            const w = await projects(h);
            const id = await idOf(h, w, ctx.projects[0]);
            await h.menuOf(w, `#list [data-id="${id}"]`, 'copy');
            // The copy opens in its own project window.
            const pw = await h.win(/^project:/, 60000);
            await h.until(pw, "!!document.getElementById('close')");
            await h.settle(2200, 20000);
            await h.click(pw, '#close');
            await h.waitFor(() => !h.windows().some((n) => n.startsWith('project:')), 10000, 'the copy window closed');
          },
        },
        {
          name: 'remove-copy',
          run: async (h) => {
            const w = await projects(h);
            // The copy's row: its name is the project's with " — копия" (main/worktree.js).
            const copy = await h.waitFor(
              () =>
                h.js(
                  w,
                  `(() => { const e = [...document.querySelectorAll('#list .row[data-id], #list .tile[data-id]')].find((x) => x.textContent.includes('копия')); return e ? e.dataset.id : ''; })()`,
                ),
              10000,
              'the row of the copy',
            );
            await h.menuOf(w, `#list [data-id="${copy}"]`, 'removeCopy');
            await h.dialogButton(w, '.yes');
            await h.waitFor(
              () => h.js(w, `!document.querySelector('#list [data-id="${copy}"]')`),
              30000,
              'the copy gone',
            );
          },
        },
        {
          name: 'history',
          run: async (h, ctx) => {
            const w = await projects(h);
            const id = await idOf(h, w, ctx.projects[1]);
            await h.menuOf(w, `#list [data-id="${id}"]`, 'history');
            await h.dialogButton(w, '.yes');
            await h.waitFor(() => fs.existsSync(path.join(ctx.projects[1], '.git')), 30000, 'beta has history');
          },
        },
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const w = await projects(h);
            await h.click(w, '#close');
          },
        },
      ]),
    },
  ],
};
