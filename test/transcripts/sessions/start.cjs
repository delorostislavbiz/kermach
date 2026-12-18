// kermach-transcript session 1 `start` (docs/main-design.md §7.3): an empty data folder; the Projects window opens with
// its start-up calls; quit by the window's own close button.
'use strict';

/**
 * The calls the Projects window makes at its start, with an answer, by name (the invokes of the baseline main/start.jsonl).
 * The step waits for their answers, not only for 2.2 s of quiet: the answer of `history:waits` waits for the worker of
 * History, and under load it came after the step was over (#284, run 50314641909).
 */
const START_CALLS = [
  'projects:orcaHas',
  'auto:summary',
  'tasks:summary',
  'settings:get',
  'projects:list',
  'history:waits',
];

module.exports = {
  START_CALLS,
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
            const calls = h.answered('projects', START_CALLS);
            const w = await h.win(/^projects$/);
            await h.until(w, "!!document.getElementById('close')");
            await calls;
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
