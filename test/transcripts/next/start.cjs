// The twin of sessions/start.cjs on the new pages (docs/renderer-design.md §7.2): an empty data folder; the
// Projects window opens with its start-up calls; quit by the window's own close button.
'use strict';
const session = require('../sessions/start.cjs');

module.exports = {
  name: 'start',
  pages: 'projects:next,project:next',
  fixture: session.fixture,
  launches: [
    {
      args: () => [],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            const calls = h.answered('projects', session.START_CALLS);
            const w = await h.win(/^projects$/);
            await h.next.wait(w, 'projects.close');
            await calls;
          },
        },
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const w = await h.win(/^projects$/);
            await h.next.click(w, 'projects.close');
          },
        },
      ],
    },
  ],
};
