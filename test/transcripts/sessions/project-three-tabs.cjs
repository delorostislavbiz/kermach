// kermach-transcript session 2 `project-three-tabs` (docs/main-design.md §7.3): one project, started with
// `--project <dir>`; three shell tabs from the "+" menu; `echo <marker>` in each; rename one, reorder, hide and show
// one, close one; close the window. The last window closed ends the app (main/main.js:616), so "open it again" is a
// second launch on the same data folder and daemon: the tabs come back (`term:list` with `open`, `attach`).
'use strict';
const path = require('path');

const marker = (i) => `kermach-transcript-mark-${i}`;
/** The project window and its strip after the page has drawn it. */
async function projectWindow(h) {
  const w = await h.win(/^project:/);
  await h.until(w, "!!document.getElementById('addShell') && !!document.getElementById('newTab')");
  return w;
}
/** The tabs of the strip that the session made, in the strip's order. */
const strip = (h, w) => h.sids(w);
const state = { made: [] };

module.exports = {
  name: 'project-three-tabs',
  fixture: (base) => ({ projects: [path.join(base, 'projects', 'alpha')] }),
  launches: [
    {
      args: (ctx) => ['--project', ctx.projects[0]],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            const w = await projectWindow(h);
            await h.settle(1500, 15000);
            state.made = [];
            const now = await strip(h, w);
            if (now.length) throw new Error(`a new project window has tabs already: ${now.join(', ')}`);
          },
        },
        ...[1, 2, 3].map((i) => ({
          name: `tab-${i}`,
          run: async (h) => {
            const w = await projectWindow(h);
            const before = await strip(h, w);
            await h.click(w, '#newTab');
            await h.until(w, "document.getElementById('adds').classList.contains('open')", 5000);
            await h.click(w, '#addShell');
            const sid = await h.waitFor(
              async () => (await strip(h, w)).find((s) => !before.includes(s) && !s.startsWith('-')),
              20000,
              `shell tab ${i}`,
            );
            state.made.push(sid);
          },
        })),
        ...[1, 2, 3].map((i) => ({
          name: `echo-${i}`,
          run: async (h) => {
            const w = await projectWindow(h);
            const sid = state.made[i - 1];
            await h.click(w, `#tabs .tab[data-sid="${sid}"]`);
            await h.waitOutput(sid, '>', 1, 20000);
            await h.until(
              w,
              `(() => { const p = document.querySelector('#panes > .pane[data-sid="${sid}"]'); const t = p && p.classList.contains('on') && p.querySelector('.xterm-helper-textarea'); if (!t) return false; t.focus(); return document.activeElement === t; })()`,
              10000,
            );
            await h.type(w, `echo ${marker(i)}\r`);
            await h.waitOutput(sid, marker(i), 2, 20000);
          },
        })),
        {
          name: 'rename',
          run: async (h) => {
            const w = await projectWindow(h);
            await h.tabMenu(w, state.made[0], 'rename');
            await h.until(w, "!!document.querySelector('.dlg-back .field')", 5000);
            await h.js(
              w,
              `(() => { const f = document.querySelector('.dlg-back .field'); f.value = 'renamed-one'; f.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.dlg-back .btns .ok').click(); })()`,
            );
            await h.until(w, "!document.querySelector('.dlg-back')", 5000);
          },
        },
        {
          name: 'reorder',
          run: async (h) => {
            const w = await projectWindow(h);
            const [a, , c] = state.made;
            if (!(await h.drag(w, c, a))) throw new Error('the tabs to drag are not on the screen of the page');
            await h.waitFor(async () => (await strip(h, w))[0] === c, 5000, 'tab 3 first in the strip');
          },
        },
        {
          name: 'hide',
          run: async (h) => {
            const w = await projectWindow(h);
            const b = state.made[1];
            await h.tabMenu(w, b, 'hide');
            await h.waitFor(async () => !(await strip(h, w)).includes(b), 10000, 'tab 2 out of the strip');
            await h.until(w, "!document.getElementById('bgBtn').hidden", 5000);
          },
        },
        {
          name: 'show',
          run: async (h) => {
            const w = await projectWindow(h);
            const b = state.made[1];
            await h.click(w, '#bgBtn');
            await h.until(w, `!!document.querySelector('#bgList button[data-sid="${b}"]')`, 5000);
            await h.click(w, `#bgList button[data-sid="${b}"]`);
            await h.waitFor(async () => (await strip(h, w)).includes(b), 10000, 'tab 2 back in the strip');
          },
        },
        {
          name: 'close-tab',
          run: async (h) => {
            const w = await projectWindow(h);
            const b = state.made[1];
            await h.click(w, `#tabs .tab[data-sid="${b}"] [data-close]`);
            await h.waitFor(async () => !(await strip(h, w)).includes(b), 10000, 'tab 2 closed');
          },
        },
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
    {
      args: (ctx) => ['--project', ctx.projects[0]],
      steps: [
        {
          name: 'reopen',
          run: async (h) => {
            const w = await projectWindow(h);
            await h.waitFor(async () => (await strip(h, w)).length === 2, 20000, 'two tabs back');
          },
        },
        {
          name: 'quit',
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
