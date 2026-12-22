// What a probe says about a hidden window that did not answer a size or a press (issues #216 and #230). Without
// `require('electron')`: a probe gives its `app`.
'use strict';

/**
 * Call when the probe loads: from then on the ended child processes are counted.
 * @param {any} app the app of Electron
 * @returns {(w: any, what: string, o?: { move?: boolean }) => Promise<string>} one line of a report about a window in
 *   which `what` happened: whether the page is visible, what it has painted and when, whether it draws frames now,
 *   whether a picture of it is answered, and the GPU process. With `move`, also whether the page hears a `mouseMove`
 *   sent now: to call after the failure is written, it presses nothing. Each call of the page has its own limit, so that
 *   a stuck one does not hang the phase. It changes no result.
 */
function watch(app) {
  /** @type {string[]} */
  const gone = [];
  app.on('child-process-gone', (_e, d) => gone.push(`${d.type} ${d.reason} ${d.exitCode}`));
  return async (w, what, o = {}) => {
    const within = (p) =>
      Promise.race([
        Promise.resolve(p).then(
          (v) => ({ v }),
          (e) => ({ no: `failed: ${e && e.message}` }),
        ),
        new Promise((r) => setTimeout(r, 3000, { no: 'no answer in 3 s' })),
      ]);
    const js = (code) => within(w.webContents.executeJavaScript(code));
    const gpu = () => {
      const m = app.getAppMetrics().find((x) => x.type === 'GPU');
      return m ? `pid ${m.pid} cpu ${m.cpu.percentCPUUsage.toFixed(1)} %` : 'no GPU process';
    };
    // First: what comes after may change them.
    const seen = await js('document.visibilityState');
    const painted = await js(
      `performance.getEntriesByType('paint').map((e) => e.name + ' at ' + Math.round(e.startTime) + ' ms').join(', ') + ' (none if empty), the page is ' + Math.round(performance.now()) + ' ms old'`,
    );
    const first = gpu();
    const frames = await js(
      'new Promise((done) => { let n = 0; const f = () => { n++; requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => done(n), 1000); })',
    );
    const second = gpu();
    const picture = await within(w.webContents.capturePage(undefined, { stayHidden: true }));
    let moved = '';
    if (o.move) {
      await js(
        `window.__moved = 0; addEventListener('mousemove', () => { window.__moved = 1; }, { capture: true, once: true }); 0`,
      );
      w.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
      await new Promise((r) => setTimeout(r, 1000));
      const heard = await js('window.__moved');
      moved = `; a mouseMove sent now: ${heard.no ?? (heard.v ? 'heard' : 'not heard in 1 s')}`;
    }
    return (
      `info ${what}: the page is ${seen.no ?? seen.v}; paint: ${painted.no ?? painted.v}; ` +
      `${frames.no ?? `${frames.v} animation frames in 1 s`}; capturePage ${picture.no ?? 'answered'}; ` +
      `GPU ${first}, 1 s later ${second}; child processes gone: ${gone.join(', ') || 'none'}${moved}`
    );
  };
}

module.exports = { watch };
