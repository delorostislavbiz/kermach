// kermach-transcript probe (not a baseline session of §7.3; run by test/transcripts/probe-worker.cjs): a program
// started from a worker thread through the app's own main/exec-worker.js is recorded and, for schtasks, doubled.
// A real `schtasks /Query /TN <a task that does not exist>` exits 1 with an error text; the double exits 0, silent.
'use strict';
const path = require('path');

module.exports = {
  name: 'probe-worker',
  fixture: () => ({ projects: [] }),
  launches: [
    {
      args: () => [],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            await h.win(/^projects$/);
          },
        },
        {
          name: 'worker-start',
          run: async () => {
            // The app's own copy of the module (cwd is the tree): the folder of its package.json `main`.
            const pkg = require(path.join(process.cwd(), 'package.json'));
            const dir = path.dirname(path.join(process.cwd(), pkg.main || 'main/main.js'));
            const { execWorker } = require(path.join(dir, 'exec-worker.js'));
            const x = execWorker();
            const task = await x.run('schtasks', ['/Query', '/TN', 'kermach-transcript-probe-no-such-task']);
            // A program that is not doubled runs for real from the thread, and is recorded too.
            const echo = await x.run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'echo kermach-transcript-probe']);
            x.stop();
            const why = [];
            if (task.err) why.push(`schtasks from the thread failed: ${JSON.stringify(task.err)}`);
            if (task.stdout || task.stderr) why.push(`schtasks from the thread printed: ${task.stdout}${task.stderr}`);
            if (!String(echo.stdout).includes('kermach-transcript-probe'))
              why.push(`cmd from the thread: ${JSON.stringify(echo)}`);
            if (why.length) throw new Error(why.join('; '));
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
