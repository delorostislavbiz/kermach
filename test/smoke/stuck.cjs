// What a probe says about a hidden window that did not answer a size or a press (issues #216 and #230). Without
// `require('electron')`: a probe gives its `app`.
'use strict';

/** The longest the whole report of the first failure takes. */
const BUDGET = 20000;
/** Trace events whose counts say where a frame and a press stop: the names are those of a recording of Chromium 156. */
const EVENTS = [
  'WinVSyncProvider::GetVSyncIntervalIfAvailable',
  'ExternalBeginFrameSource::OnBeginFrame',
  'SendBeginFrameDecision',
  'Scheduler::BeginFrame',
  'Scheduler::BeginImplFrame',
  'SendBeginMainFrame',
  'WidgetBase::WillBeginMainFrame',
  'ProxyMain::BeginMainFrame',
  'ProxyImpl::Commit',
  'LayerTreeHostImpl::ActivateSyncTree',
  'Surface::ActivateFrame',
  'DisplayScheduler::BeginFrame',
  'Display::DrawAndSwap',
  'RenderWidgetHostImpl::ForwardMouseEvent',
  'InputRouterImpl::FilterAndSendWebInputEvent',
  'WidgetInputHandlerImpl::DispatchEvent',
  'MainThreadEventQueue::HandleEvent',
  'WebFrameWidgetImpl::HandleInputEvent',
];
/** And any event of a deferred frame or of a frame sink: none is in a recording of a healthy window. */
const ALSO = /DeferMainFrame|DeferCommit|FrameSink/;

/** How many frames the page asks for and gets in one second. */
const FRAMES =
  'new Promise((done) => { let n = 0; const f = () => { n++; requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => done(n), 1000); })';
/**
 * What may keep a first frame back. A stylesheet or a picture that has not come is read from the page itself: an
 * unfinished load has no entry among the resources, and a file of the disk may have none even when finished.
 */
const LOADING = `JSON.stringify({
  ready: document.readyState,
  fonts: document.fonts.status,
  fontsLoading: [...document.fonts].filter((f) => f.status === 'loading').map((f) => f.family),
  sheetsNotLoaded: [...document.querySelectorAll('link[rel=stylesheet]')].filter((l) => !l.sheet).map((l) => l.href),
  imagesNotLoaded: [...document.images].filter((i) => !i.complete).map((i) => i.src.slice(0, 200)),
  slowOver500ms: performance.getEntriesByType('resource').filter((e) => e.duration > 500).map((e) => e.name.slice(0, 200) + ' ' + Math.round(e.duration) + ' ms'),
})`;

/** The line of a report about a window that was measured to draw nothing: the runner reads it (run-pages.cjs). */
const FROZEN = 'info stuck: the window draws no frame and gives no picture';
/**
 * No animation frame in 1 s and no answer from `capturePage`, both measured. A call that failed is not silence.
 * @param {{ v?: unknown, no?: string }} frames
 * @param {{ no?: string }} picture
 */
const frozen = (frames, picture) => frames.v === 0 && String(picture.no).startsWith('no answer');
/**
 * Whether a start ended by such a window: the report is there, and no check or error stands before it. Only such a phase
 * may begin again (docs/answers-05-s8.md §3.3).
 * @param {string} text the result file of the start
 */
function frozenStart(text) {
  const lines = text.split(/\r?\n/);
  const at = lines.indexOf(FROZEN);
  return at >= 0 && !lines.slice(0, at).some((l) => /^(FAIL |error:)/.test(l));
}

/**
 * A 2 s trace of the window through the DevTools protocol (`contentTracing` of Electron 45 writes a binary file, not
 * to be read here), with a frame asked for and a `mouseMove` sent inside it. The recording itself is not printed.
 */
async function trace(w, within) {
  const dbg = w.webContents.debugger;
  const count = new Map(EVENTS.map((n) => [n, 0]));
  let events = 0;
  let complete;
  const completed = new Promise((done) => {
    complete = done;
  });
  const onMessage = (_e, method, params) => {
    if (method === 'Tracing.tracingComplete') complete(true);
    if (method !== 'Tracing.dataCollected') return;
    for (const e of params.value) {
      if (e.ph === 'M') continue;
      events++;
      if (count.has(e.name) || ALSO.test(e.name)) count.set(e.name, (count.get(e.name) || 0) + 1);
    }
  };
  let ours = false;
  try {
    if (!dbg.isAttached()) {
      dbg.attach();
      ours = true;
    }
    dbg.on('message', onMessage);
    const start = await within(
      dbg.sendCommand('Tracing.start', { categories: 'cc,viz,gpu,input', transferMode: 'ReportEvents' }),
    );
    if (start.no) return `Tracing.start: ${start.no}`;
    w.webContents.executeJavaScript('requestAnimationFrame(() => {}); 0').catch(() => {});
    w.webContents.sendInputEvent({ type: 'mouseMove', x: 6, y: 6 });
    await new Promise((r) => setTimeout(r, 2000));
    const end = await within(dbg.sendCommand('Tracing.end'));
    const all = await within(completed);
    const lines = [...count].map(([name, n]) => `${name} ${n}`).join('; ');
    return `${events} events${end.no || all.no ? ', the recording did not end' : ''}: ${lines}`;
  } finally {
    dbg.removeListener('message', onMessage);
    if (ours && dbg.isAttached()) dbg.detach();
  }
}

/**
 * The report of the first failure, after the line of `what`: what is loading (C), a trace (D), the frames of the other
 * windows and of a new hidden one (B), and last, as it may wake the window, its own frames with the throttling off (A).
 * A says nothing for pages-list.cjs: it turns the throttling off before its steps, and `list-old` failed with that
 * (#230).
 */
async function deeper(w, within) {
  const BrowserWindow = w.constructor;
  const out = [];
  const frames = async (win) => {
    const r = await within(win.webContents.executeJavaScript(FRAMES));
    return r.no ?? `${r.v} frames in 1 s`;
  };
  const part = async (name, run) => {
    try {
      out.push(`info ${name}: ${await run()}`);
    } catch (e) {
      out.push(`info ${name}: failed: ${e.message}`);
    }
  };
  await part('loading', async () => {
    const r = await within(w.webContents.executeJavaScript(LOADING));
    return r.no ?? r.v;
  });
  await part('trace', () => trace(w, within));
  await part('other windows', async () => {
    const others = BrowserWindow.getAllWindows().filter((o) => o !== w && !o.isDestroyed());
    const lines = await Promise.all(
      others.map(async (o) => `"${o.getTitle()}" ${o.webContents.getURL().split('/').pop()} ${await frames(o)}`),
    );
    return lines.join(', ') || 'none open';
  });
  await part('a new hidden window', async () => {
    const fresh = new BrowserWindow({ show: false });
    try {
      const load = await within(fresh.loadURL('data:text/html,<body>new'));
      return load.no ?? (await frames(fresh));
    } finally {
      fresh.destroy();
    }
  });
  await part('this window, throttling off', async () => {
    w.webContents.setBackgroundThrottling(false);
    await new Promise((r) => setTimeout(r, 500));
    const n = await frames(w);
    const picture = await within(w.webContents.capturePage(undefined, { stayHidden: true }));
    return `${n}; capturePage ${picture.no ?? 'answered'}`;
  });
  return out.join('\n');
}

/**
 * Call when the probe loads: from then on the ended child processes are counted.
 * @param {any} app the app of Electron
 * @returns {(w: any, what: string, o?: { move?: boolean }) => Promise<string>} one line of a report about a window in
 *   which `what` happened: whether the page is visible, what it has painted and when, whether it draws frames now,
 *   whether a picture of it is answered, and the GPU process. With `move`, also whether the page hears a `mouseMove`
 *   sent now: to call after the failure is written, it presses nothing. Each call of the page has its own limit, so that
 *   a stuck one does not hang the phase. It turns no result: for a window measured to draw nothing it adds the line
 *   FROZEN, and the runner starts such a phase again. The first failure of a probe gets more lines
 *   (`deeper`), all within 20 s or what is left of the time of the phase.
 */
function watch(app) {
  /** @type {string[]} */
  const gone = [];
  app.on('child-process-gone', (_e, d) => gone.push(`${d.type} ${d.reason} ${d.exitCode}`));
  let first = true;
  return async (w, what, o = {}) => {
    const deep = first;
    first = false;
    // The runner ends a phase at 120 s, `side` at 300 s.
    const phase = String(process.env.SMOKE_PHASE).startsWith('side') ? 300 : 120;
    const until = Date.now() + Math.min(BUDGET, Math.max(0, (phase - 10 - process.uptime()) * 1000));
    const within = (p) => {
      const ms = deep ? Math.max(1, Math.min(3000, until - Date.now())) : 3000;
      return Promise.race([
        Promise.resolve(p).then(
          (v) => ({ v }),
          (e) => ({ no: `failed: ${e && e.message}` }),
        ),
        new Promise((r) => setTimeout(r, ms, { no: `no answer in ${Math.round(ms / 100) / 10} s` })),
      ]);
    };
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
    const before = gpu();
    const frames = await js(FRAMES);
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
    const line =
      `info ${what}: the page is ${seen.no ?? seen.v}; paint: ${painted.no ?? painted.v}; ` +
      `${frames.no ?? `${frames.v} animation frames in 1 s`}; capturePage ${picture.no ?? 'answered'}; ` +
      `GPU ${before}, 1 s later ${second}; child processes gone: ${gone.join(', ') || 'none'}${moved}` +
      (frozen(frames, picture) ? `\n${FROZEN}` : '');
    return deep ? `${line}\n${await deeper(w, within)}` : line;
  };
}

module.exports = { FROZEN, frozen, frozenStart, watch };
