// kermach-transcript session 1 `start` (docs/main-design.md §7.3): an empty data folder; the Projects window opens with
// its start-up calls; quit by the window's own close button.
'use strict';

module.exports = {
  name: 'start',
  /** What the runner prepares before the first launch: the project folders (none here). */
  fixture: () => ({ projects: [] }),
  launches: [
    {
      args: () => [],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            const w = await h.win(/^projects$/);
            await h.until(w, "!!document.getElementById('close')");
          },
        },
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const w = await h.win(/^projects$/);
            await h.click(w, '#close');
          },
        },
      ],
    },
  ],
};
