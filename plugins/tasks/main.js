// @ts-check
// "Tasks" (t1159): the main part for the project window: open the "Tasks" window and the count of today's tasks for the row in the left list.
// There is one window per app and it lives in app.js; we take its entry from globalThis, not require('./app'): the plugin bridge erases
// the plugin folder from require.cache, and a new module would not know about the open window (d337).

/** @param {{ project: { path: string }, log: (m: string) => void }} ctx */
module.exports = (ctx) => ({
  /** @param {string} cmd */
  handle(cmd) {
    const api = /** @type {any} */ (globalThis)[Symbol.for('kermach.tasks')];
    if (!api) return { error: 'окно «Дела» не подключено' };
    if (cmd === 'open') return api.open(ctx.project.path);
    if (cmd === 'summary') return api.summary(ctx.project.path);
    return { error: `нет команды ${cmd}` };
  },
});
