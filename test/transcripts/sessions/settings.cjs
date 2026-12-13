// kermach-transcript session 4 `settings` (docs/main-design.md §7.3): the Settings dialog of the Projects window
// (renderer/dialogs.js settings): the label language, the window zoom, the terminal font size, the theme, the sound,
// the folder of new projects (the open dialog answered by the session's script), the API key (a fixture key, a secret
// in the normalization: test/transcripts/normalize.cjs). Every change goes through the dialog's own controls.
'use strict';
const path = require('path');

/** The fixture API key: not a real key, the normalization names it <secret>. */
const KEY = 'sk-ant-api03-kermach-transcript-fixture-key-000000000000';
const DLG = '.dlg-back';

async function projects(h) {
  const w = await h.win(/^projects$/);
  await h.until(w, "!!document.getElementById('settings')");
  return w;
}
/** The Settings dialog is open, on section `p`. */
async function section(h, w, p) {
  await h.until(w, `!!document.querySelector('${DLG} .set-nav button[data-p="${p}"]')`, 10000);
  await h.click(w, `${DLG} .set-nav button[data-p="${p}"]`);
  await h.until(w, `!document.querySelector('${DLG} .set-pane[data-p="${p}"]').hidden`, 5000);
}
/** Sets a <select> of the dialog the way a person does: the value, then its change event. */
const choose = (h, w, finder, value) =>
  h.js(
    w,
    `(() => { const s = (${finder})(); if (!s) return false; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); return s.value === ${JSON.stringify(value)}; })()`,
  );
/** The select of the program language (dialogs.js langRow): the one with a "uk" option. */
const LANG = `() => [...document.querySelectorAll('${DLG} select')].find((s) => [...s.options].some((o) => o.value === 'uk'))`;

/** Every step of the launch settles after WAITS_MS and a margin. */
const withQuiet = (steps) => steps.map((s) => ({ quiet: 2200, ...s }));

module.exports = {
  name: 'settings',
  fixture: (base) => ({ projects: [path.join(base, 'projects', 'new-projects')] }),
  launches: [
    {
      args: () => [],
      // A change of the projects or the settings asks the page for its "waiting" icons again after WAITS_MS (1.5 s,
      // renderer/projects-page.js:533): a step settles after a longer quiet than that, so the call falls in its step.
      steps: withQuiet([
        {
          name: 'open',
          run: async (h) => {
            const w = await projects(h);
            await h.click(w, '#settings');
            await section(h, w, 'look');
          },
        },
        {
          name: 'language-uk',
          run: async (h) => {
            const w = await projects(h);
            await section(h, w, 'plg');
            await h.waitFor(() => h.js(w, `!!(${LANG})()`), 10000, 'the language list');
            if (!(await choose(h, w, LANG, 'uk'))) throw new Error('the language list has no "uk"');
            await h.until(
              w,
              "document.documentElement.lang === 'uk' || document.getElementById('settings').textContent.trim() !== 'Настройки'",
              10000,
            );
          },
        },
        {
          name: 'language-back',
          run: async (h) => {
            const w = await projects(h);
            if (!(await choose(h, w, LANG, ''))) throw new Error('the language list has no Russian');
            await h.until(w, "document.getElementById('settings').textContent.includes('Настройки')", 10000);
          },
        },
        {
          name: 'zoom',
          run: async (h) => {
            const w = await projects(h);
            await section(h, w, 'look');
            await h.click(w, `${DLG} .seg button[data-z="110"]`);
            await h.until(
              w,
              `document.querySelector('${DLG} .seg button[data-z="110"]').classList.contains('on')`,
              5000,
            );
          },
        },
        {
          name: 'font',
          run: async (h) => {
            const w = await projects(h);
            const before = Number(await h.js(w, `document.querySelector('${DLG} .num').value`));
            await h.click(w, `${DLG} .p`);
            await h.until(w, `Number(document.querySelector('${DLG} .num').value) === ${before + 1}`, 5000);
          },
        },
        {
          name: 'theme',
          run: async (h) => {
            const w = await projects(h);
            if (!(await choose(h, w, `() => document.querySelector('${DLG} .tms')`, 'kermach:dark')))
              throw new Error('the theme list has no "kermach:dark"');
          },
        },
        {
          name: 'sound',
          run: async (h) => {
            const w = await projects(h);
            await section(h, w, 'gen');
            const was = await h.js(w, `document.querySelector('${DLG} .snd').checked`);
            await h.click(w, `${DLG} .snd`);
            await h.until(w, `document.querySelector('${DLG} .snd').checked === ${!was}`, 5000);
          },
        },
        {
          name: 'projects-folder',
          run: async (h, ctx) => {
            const w = await projects(h);
            await section(h, w, 'gen');
            const dir = ctx.projects[0];
            h.answerDialog({ canceled: false, filePaths: [dir] });
            await h.click(w, `${DLG} .dirs .pick[data-k="projectsBase"]`);
            await h.until(
              w,
              `document.querySelector('${DLG} input.dir[data-k="projectsBase"]').value === ${JSON.stringify(dir)}`,
              10000,
            );
          },
        },
        {
          name: 'api-key',
          run: async (h) => {
            const w = await projects(h);
            await section(h, w, 'api');
            await h.js(
              w,
              `(() => { const i = document.querySelector('${DLG} .akey'); i.value = ${JSON.stringify(KEY)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`,
            );
            await h.click(w, `${DLG} .asv`);
            // Saved: the field is emptied and the delete button appears (the key is encrypted by DPAPI in main).
            await h.until(w, `!document.querySelector('${DLG} .adel').hidden`, 30000);
          },
        },
        {
          name: 'close-dialog',
          run: async (h) => {
            const w = await projects(h);
            await h.click(w, `${DLG} .cancel`);
            await h.until(w, `!document.querySelector('${DLG}')`, 5000);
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
  KEY,
};
