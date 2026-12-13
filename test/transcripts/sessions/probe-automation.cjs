// kermach-transcript probe (not a baseline session of §7.3; run by test/transcripts/probe-automation.cjs), part 4 of
// S3: an automation run started by "Run now" (auto:run-now) and by the catch-up of a skipped run
// (plugins/automations/app.js catchUpNow, every 60 s) is a detached `<exe> … --automation <id>` that would run
// without the recorder's doubles. The probe shows that both are recorded and doubled, not started; the scheduling
// goes through the app's own seam KERMACH_SCHTASKS to a fake schtasks of the run.
'use strict';
const path = require('path');

const fake = require('./fake-schtasks.cjs');

const autos = async (h) => {
  const w = await h.win(/^plugin:automations$/, 30000);
  await h.until(w, '!!window.auto && !!document.getElementById("close")', 30000);
  return w;
};

module.exports = {
  name: 'probe-automation',
  strictProcesses: true,
  fixture: (base) => {
    const f = fake.fixture(base);
    return { projects: [], env: f.env, prepare: f.write };
  },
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
          name: 'automations-window',
          run: async (h) => {
            const w = await h.win(/^projects$/);
            await h.click(w, '#autos');
            await autos(h);
          },
        },
        {
          name: 'save',
          run: async (h) => {
            const w = await autos(h);
            const r = await h.js(
              w,
              `window.auto.save({ name: 'probe', agent: 'claude', model: 'auto', budget: 1, repeat: { kind: 'daily', time: '09:00' }, catchUp: true, on: true, task: 'probe' })`,
            );
            if (!r || !r.ok) throw new Error(`save: ${JSON.stringify(r)}`);
            h.probeDir = r.dir;
          },
        },
        {
          name: 'run-now',
          run: async (h) => {
            const w = await autos(h);
            const r = await h.js(w, `window.auto.runNow(${JSON.stringify(h.probeDir)})`);
            if (!r || !r.ok) throw new Error(`run-now: ${JSON.stringify(r)}`);
          },
        },
        {
          name: 'catch-up',
          max: 120000,
          run: async (h) => {
            // A skipped run, as the Scheduler's run would mark it (conditions.markSkipped), then the app's 60 s catch-up.
            const store = require(path.join(process.cwd(), 'plugins', 'automations', 'store.js'));
            const conditions = require(path.join(process.cwd(), 'plugins', 'automations', 'conditions.js'));
            const data = process.env.KERMACH_DATA;
            const item =
              store.list(data, []).find((i) => i.dir === h.probeDir) ||
              store.list(data, []).find((i) => i.cfg && i.cfg.name === 'probe');
            if (!item) throw new Error('the probe automation is not in the list');
            conditions.markSkipped(data, item.id, item.cfg, ['probe']);
            await h.waitFor(() => !conditions.pending(data, item.id), 100000, 'the catch-up took the skipped run');
          },
        },
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const a = await autos(h);
            await h.click(a, '#close');
            await h.waitFor(() => !h.windows().includes('plugin:automations'), 10000, 'automations closed');
            const w = await h.win(/^projects$/);
            await h.click(w, '#close');
          },
        },
      ],
    },
  ],
};
