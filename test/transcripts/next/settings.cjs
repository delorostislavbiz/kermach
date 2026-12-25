// The twin of sessions/settings.cjs on the new pages (docs/renderer-design.md §7.2): the window "Settings" opened by
// the button of the header; the language, the zoom, the font, the theme, the sound, the folder of new projects, the API
// key. Every change goes through the window's own controls.
'use strict';
const session = require('../sessions/settings.cjs');

async function projects(h) {
  const w = await h.win(/^projects$/);
  await h.next.wait(w, 'projects.settings', '', 20000);
  return w;
}
/** The window is open, on section `p`. */
async function section(h, w, p) {
  const at = `[data-id="${p}"]`;
  await h.next.wait(w, 'settings.section', at);
  await h.next.click(w, 'settings.section', at);
  await h.until(w, `${el(h.next.sel('settings.section', at))}.classList.contains('on')`, 5000);
}
/** The element of a selector, for an expression in the page. The testid stays in `h.next.sel`: the test of the testids finds it there. */
const el = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
/** Sets a list of the window the way a person does. */
async function choose(h, w, sel, value) {
  await h.until(w, `[...(${el(sel)}?.options ?? [])].some((o) => o.value === ${JSON.stringify(value)})`, 10000);
  await h.js(
    w,
    `(() => { const s = ${el(sel)}; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );
}

/** @type {Record<string, (h: any, ctx: any) => Promise<void>>} */
const run = {
  open: async (h) => {
    const w = await projects(h);
    await h.next.click(w, 'projects.settings');
    await section(h, w, 'look');
  },
  'language-uk': async (h) => {
    const w = await projects(h);
    await section(h, w, 'plg');
    await choose(h, w, h.next.sel('settings.lang'), 'uk');
    await h.until(w, "document.documentElement.lang === 'uk'", 10000);
  },
  'language-back': async (h) => {
    const w = await projects(h);
    await choose(h, w, h.next.sel('settings.lang'), '');
    await h.until(w, `${el(h.next.sel('projects.settings'))}.textContent.includes('Настройки')`, 10000);
  },
  zoom: async (h) => {
    const w = await projects(h);
    await section(h, w, 'look');
    await h.next.click(w, 'settings.zoom', '[data-id="110"]');
    await h.until(w, `${el(h.next.sel('settings.zoom', '[data-id="110"]'))}.classList.contains('on')`, 5000);
  },
  font: async (h) => {
    const w = await projects(h);
    const before = Number(await h.js(w, `${el(h.next.sel('settings.font'))}.value`));
    await h.next.click(w, 'settings.font-more');
    await h.until(w, `Number(${el(h.next.sel('settings.font'))}.value) === ${before + 1}`, 5000);
  },
  theme: async (h) => {
    const w = await projects(h);
    await choose(h, w, h.next.sel('settings.theme'), 'kermach:dark');
  },
  sound: async (h) => {
    const w = await projects(h);
    await section(h, w, 'gen');
    const was = await h.js(w, `${el(h.next.sel('settings.sound'))}.checked`);
    await h.next.click(w, 'settings.sound');
    await h.until(w, `${el(h.next.sel('settings.sound'))}.checked === ${!was}`, 5000);
  },
  'projects-folder': async (h, ctx) => {
    const w = await projects(h);
    await section(h, w, 'gen');
    const dir = ctx.projects[0];
    h.answerDialog({ canceled: false, filePaths: [dir] });
    await h.next.click(w, 'settings.folder-pick', '[data-id="projectsBase"]');
    const field = el(h.next.sel('settings.folder', '[data-id="projectsBase"]'));
    await h.until(w, `${field}.value === ${JSON.stringify(dir)}`, 10000);
  },
  'api-key': async (h) => {
    const w = await projects(h);
    await section(h, w, 'api');
    await h.js(
      w,
      `(() => { const i = ${el(h.next.sel('settings.api-key'))}; i.value = ${JSON.stringify(session.KEY)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );
    await h.next.click(w, 'settings.api-save');
    // Saved: the button that deletes the key appears (the key is encrypted by DPAPI in main).
    await h.until(w, `${el(h.next.sel('settings.api-delete'))}?.getClientRects().length > 0`, 30000);
  },
  'close-dialog': async (h) => {
    const w = await projects(h);
    await h.next.dialogButton(w, 'cancel');
  },
  quit: async (h) => {
    const w = await projects(h);
    await h.next.click(w, 'projects.close');
  },
};

module.exports = {
  ...session,
  pages: 'projects:next,project:next',
  launches: session.launches.map((launch) => ({
    ...launch,
    steps: launch.steps.map((step) => ({ ...step, run: run[step.name] })),
  })),
};
