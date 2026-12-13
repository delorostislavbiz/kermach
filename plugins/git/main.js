// @ts-check
// The built-in "Git" plugin (t182), the main part on the shared plugin bridge (main\plugin-bridge.js, t256, t266): the status command gives
// the branch and changed files of the window's project folder. The bridge supplies the folder (ctx.project is the window's project), not the call: a window cannot ask
// about a foreign folder. Read-only. stop() exists, so a reopened window gets main.js and status.js again from disk.
// git runs from its own thread (main\exec-worker.js, t449): the window polls every 10-30 s (t1430), and launching a program from the main process
// held it for up to 1.5 s, freezing all windows. stop() ends the thread.
// t1168: numstat gives "+N -M" per file for the tree; diff gives one file's changes for the "Changes" tab; log and commit give the latest commits.
const { cut, readStatus, readNumstat, diffFile, readLog, commitFiles } = require('./status');
const { execWorker } = require('../../dist/main/exec-worker');
// t1170: restore points in the panel and rollback to a point (section (b), stage 6). The point number from the window is looked up in our own list, so a foreign commit is not accepted.
const points = require('./points');
const rollback = require('./rollback');

/** A file path from the window: relative only, inside the project, with "/" separators. @param {any} p */
const relOk = (p) => typeof p === 'string' && p !== '' && !/^[\\/]|^[a-z]:|(^|[\\/])\.\.([\\/]|$)|^-/i.test(p);

/** @param {{ project: { path: string }, log: (m: string) => void, terminals?: () => Promise<any> }} ctx */
module.exports = (ctx) => {
  const ex = execWorker(ctx.log);
  const dir = ctx.project.path;
  return {
    /** @param {string} cmd @param {any[]} args */
    async handle(cmd, ...args) {
      if (!dir) return { repo: false };
      if (String(cmd).startsWith('multi')) return require('./multi').handle(ctx, cmd, args);
      if (cmd === 'status') return readStatus(dir, ex.run, { force: !!(args[0] && args[0].force) });
      if (cmd === 'numstat') return readNumstat(dir, ex.run);
      if (cmd === 'diff') {
        const o = args[1] && typeof args[1] === 'object' ? args[1] : {};
        if (!relOk(args[0]) || (o.oldPath && !relOk(o.oldPath))) return { error: 'путь вне проекта' };
        return diffFile(dir, args[0], { oldPath: o.oldPath || '', all: !!o.all, whole: !!o.whole }, ex.run);
      }
      if (cmd === 'log') return readLog(dir, 10, ex.run);
      if (cmd === 'commit') return commitFiles(dir, String(args[0] || ''), ex.run);
      if (cmd === 'points') return { list: await points.list(dir, ex.run) };
      if (cmd === 'pointFiles') {
        const p = (await points.list(dir, ex.run)).find((x) => x.n === args[0]);
        if (!p) return { error: 'нет такой точки' };
        // t2148: filesOf treats any cat-file failure as "there is no previous tree"; a time limit is not that, and goes to the page as a refusal.
        let no = '';
        const r = await points.filesOf(dir, p, async (f, a, o) => { const x = await ex.run(f, a, o); no = no || cut(x.err); return x; });
        return r.prevMissing && no ? { error: no } : r;
      }
      if (cmd === 'rollbackPlan') {
        const r = await rollback.plan(dir, args[0], ex.run);
        // Project agents that are writing files now: the confirmation window warns about them (spec, step 2 of the rollback).
        const t = ctx.terminals ? await ctx.terminals().catch(() => null) : null;
        const tabs = t && Array.isArray(t.tabs) ? t.tabs : [];
        return { ...r, working: tabs.filter((x) => x.state === 'working').map((x) => ({ sid: x.sid, title: x.title, kind: x.kind })) };
      }
      if (cmd === 'rollback') return rollback.restore(dir, args[0], { run: ex.run });
      // t1171: "Enable history" from the panel, for a project with its own git (the panel is visible only under git). The size check and the first point are in enable.js.
      if (cmd === 'enableHistory') return require('./enable').enable(dir, { run: ex.run, log: ctx.log });
      return { error: `нет команды ${cmd}` };
    },
    stop() { ex.stop(); },
  };
};
