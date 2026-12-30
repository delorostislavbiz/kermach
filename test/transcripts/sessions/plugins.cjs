// kermach-transcript session 6a `plugins` (docs/main-design.md §7.3 item 6, split in part 4 of S3; channel next, no
// run in channel stable). The built-in plugins switched off and on from Settings (the `.plg` checkboxes of the project
// window's Settings), all but `stream` and `themes` (plugins-calls.cjs PLUGINS says why; test/smoke/plugin-parts.cjs
// switches `stream`); the windows of the plugins opened from the Projects window's own buttons; the channels
// S5 moves (§8.2) called at least once each. No automation run: "Run now" and the catch-up are never reached, and
// strictProcesses doubles every encoded or stdin powershell (record.cjs installProcesses).
'use strict';
const path = require('path');
const calls = require('./plugins-calls.cjs');

const DLG = '.dlg-back';
const projectWin = async (h) => {
  const w = await h.win(/^project:/);
  await h.until(w, "!!document.getElementById('sideSet') && !!document.getElementById('close')");
  return w;
};
const projectsWin = async (h) => {
  const w = await h.win(/^projects$/);
  await h.until(w, "!!document.getElementById('autos') && !!document.getElementById('close')");
  return w;
};
/** A window of a plugin by name, its page drawn (its own title bar with a close button). */
const pluginWin = async (h, name) => {
  const w = await h.win(new RegExp(`^plugin:${name}$`), 30000);
  await h.until(w, "!!document.getElementById('close')", 30000);
  return w;
};
const closePlugin = async (h, name) => {
  const w = await pluginWin(h, name);
  await h.click(w, '#close');
  await h.waitFor(() => !h.windows().includes(`plugin:${name}`), 10000, `plugin:${name} closed`);
};
/** Every step settles after the Projects window's 1.5 s re-ask and a margin (as sessions 4 and 5). */
const withQuiet = (steps) => steps.map((s) => ({ quiet: 2200, ...s }));

module.exports = {
  name: 'plugins',
  strictProcesses: true,
  fixture: (base) => ({
    projects: [path.join(base, 'projects', 'plug')],
    prepare: ({ projects: [dir] }) => calls.prepare(dir),
  }),
  launches: [
    {
      args: ({ projects: [dir] }) => ['--project', dir],
      steps: withQuiet([
        {
          name: 'open',
          run: async (h) => {
            await projectWin(h);
            await h.settle(2500, 20000);
          },
        },
        {
          name: 'settings-plugins',
          run: async (h) => {
            const w = await projectWin(h);
            await h.click(w, '#sideSet');
            await h.until(w, `!!document.querySelector('${DLG} .set-nav button[data-p="plg"]')`, 10000);
            await h.click(w, `${DLG} .set-nav button[data-p="plg"]`);
            await h.until(w, `document.querySelectorAll('${DLG} .plg input[data-id]').length > 0`, 10000);
          },
        },
        ...calls.PLUGINS.flatMap((id) =>
          [false, true].map((on) => ({
            name: `${id}-${on ? 'on' : 'off'}`,
            run: async (h) => {
              const w = await projectWin(h);
              const sel = `${DLG} .plg input[data-id="${id}"]`;
              const was = await h.js(
                w,
                `(() => { const i = document.querySelector('${sel}'); return i ? i.checked : null; })()`,
              );
              if (was === null) throw new Error(`no checkbox for the plugin ${id}`);
              // On a slow machine git may still be at work here, and main would end it by the list of processes.
              if (!on) await h.threadsIdle();
              if (was !== on) await h.click(w, sel);
              await h.until(w, `document.querySelector('${sel}').checked === ${on}`, 5000);
            },
          })),
        ),
        {
          name: 'settings-close',
          run: async (h) => {
            const w = await projectWin(h);
            await h.click(w, `${DLG} .cancel`);
            await h.until(w, `!document.querySelector('${DLG}')`, 5000);
          },
        },
        ...calls.projectSteps(projectWin),
        {
          name: 'close',
          ends: true,
          run: async (h) => {
            const w = await projectWin(h);
            await h.click(w, '#close');
          },
        },
      ]),
    },
    {
      args: () => [],
      steps: withQuiet([
        {
          name: 'open',
          run: async (h) => {
            await projectsWin(h);
          },
        },
        ...[
          ['autos', 'automations'],
          ['navTasks', 'tasks'],
          ['dash', 'dashboard'],
        ].flatMap(([button, name]) => [
          {
            name: `${name}-window`,
            run: async (h) => {
              const w = await projectsWin(h);
              await h.click(w, `#${button}`);
              await pluginWin(h, name);
              await h.settle(2500, 20000);
            },
          },
          ...calls.windowSteps(name, pluginWin),
          { name: `${name}-close`, run: async (h) => closePlugin(h, name) },
        ]),
        ...calls.projectsSteps(projectsWin),
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const w = await projectsWin(h);
            await h.click(w, '#close');
          },
        },
      ]),
    },
  ],
};
