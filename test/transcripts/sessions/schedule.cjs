// kermach-transcript session 6b `schedule` (docs/main-design.md §7.3 item 6, split in part 4 of S3): the scheduling of
// automations end to end, in channel next through the app's own seam KERMACH_SCHTASKS (plugins/automations/
// schedule.js:87-94, in v1.1.1 too) to the fake of sessions/fake-schtasks.cjs; never channel stable, never the real
// Task Scheduler. What schtasks got (its arguments and the task XML) is in the data snapshot of each step.
// Create a daily one switched on, change its time, switch it off and on, delete it; then an hourly one, changed to
// weekly, deleted. One automation at a time: the list is in the order of the random numbers (store.list). No run: "Run now"
// and the catch-up are not reached, and strictProcesses doubles them anyway (record.cjs installProcesses).
'use strict';
const fake = require('./fake-schtasks.cjs');

const autos = async (h) => {
  const w = await h.win(/^plugin:automations$/, 30000);
  await h.until(w, "!!window.auto && !!document.getElementById('close')", 30000);
  return w;
};
/** One call of the automations window's own bridge; an answer with `error` fails the step. */
const call = (name, code, keep) => ({
  name,
  run: async (h) => {
    const w = await autos(h);
    const r = await h.js(
      w,
      `Promise.resolve(${code}).then((r) => { ${keep ? `window.${keep} = r && r.dir;` : ''} return r; })`,
    );
    if (!r || r.error) throw new Error(`${name}: ${JSON.stringify(r)}`);
  },
});
const form = (o) =>
  JSON.stringify({ agent: 'claude', model: 'auto', budget: 1, catchUp: false, task: 'A task of the session.', ...o });

module.exports = {
  name: 'schedule',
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
          quiet: 2200,
          run: async (h) => {
            await h.win(/^projects$/);
          },
        },
        {
          name: 'automations-window',
          quiet: 2200,
          run: async (h) => {
            const w = await h.win(/^projects$/);
            await h.click(w, '#autos');
            await autos(h);
            await h.settle(2500, 20000);
          },
        },
        call(
          'daily-create',
          `auto.save(${form({ name: 'daily', repeat: { kind: 'daily', time: '09:00' }, on: true })})`,
          '__daily',
        ),
        call(
          'daily-time',
          `auto.save({ ...${form({ name: 'daily', repeat: { kind: 'daily', time: '18:30' }, on: true })}, dir: window.__daily })`,
        ),
        call('daily-off', 'auto.toggle(window.__daily, false)'),
        call('daily-on', 'auto.toggle(window.__daily, true)'),
        call('delete-daily', 'auto.remove(window.__daily)'),
        call(
          'hourly-create',
          `auto.save(${form({ name: 'hourly', repeat: { kind: 'hours', hours: 3, time: '08:00', date: '2026-11-28' }, on: true })})`,
          '__hourly',
        ),
        call(
          'weekly-change',
          `auto.save({ ...${form({ name: 'hourly', repeat: { kind: 'weekly', day: 1, time: '07:15' }, on: true })}, dir: window.__hourly })`,
        ),
        call('delete-hourly', 'auto.remove(window.__hourly)'),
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
      ].map((s) => ({ quiet: 2200, ...s })),
    },
  ],
};
