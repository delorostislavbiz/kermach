// The Electron entry of scripts/perf-term.cjs: a staged app is run as it is, with nothing of it on the screen (the
// stubs are those of scripts/perf-baseline-main.cjs), and its project window is measured from outside. No product
// code is changed: the marks go into the page by executeJavaScript at dom-ready, and they wrap the global xterm
// `Terminal.prototype.write` of the legacy page (renderer/index.html loads xterm as a classic script).
//
//   PT_APP    the staged app folder (its package.json `main` is run)
//   PT_OUT    the result: one JSON line a measure
//   PT_NOTES  the notes: `<ms since epoch> <pid> <event>`
//   PT_MODE   ready (open the window and quit), echo or pour
//   PT_SIDS   JSON: the daemon tabs of the project, [{ sid, ping }] (ping: what to write into the tab so that it prints)
//   PT_KEYS   echo: the number of keys (40)
//   PT_POURS  pour: the number of pours (3)
//   PT_TAG    a label copied into every row
//   PT_UI     the side: legacy or next (the switch --pages is on the command line, see scripts/perf-term-side.cjs)
//
// Clock: performance.timeOrigin + performance.now(), in this process and in the page, as scripts/perf-hops.cjs.
// The points of the echo: t0 just before webContents.sendInputEvent (here); k keydown of «~» on the page (capture);
// d xterm's onData with «~»; w Terminal.write with the echo; p the write's callback (xterm parsed it); r the first
// onRender after p (xterm drew the rows: WebGL draw calls or DOM rows, not the frame on the screen); f the next
// requestAnimationFrame after r.
// The points of a pour: trig just before the daemon `write` of «g» (here); start the first write that holds the
// start mark; end_w the write that holds the end mark; end_p its callback (all parsed); end_r the first onRender after
// end_p (a hidden tab is not drawn: 0). chars: the characters handed to write from the start mark to the end mark.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const side = require('./perf-term-side.cjs');
const Module = require('node:module');

const NOTES = String(process.env.PT_NOTES);
const note = (m) => {
  try {
    fs.appendFileSync(NOTES, `${Date.now()} ${process.pid} ${m}\n`);
  } catch {
    // best effort
  }
};
process.on('uncaughtException', (e) => {
  note(`uncaughtException ${String((e && e.stack) || e).split('\n')[0]}`);
  require('electron').app.exit(1);
});
const electron = require('electron');
const { app, BrowserWindow, dialog } = electron;
dialog.showErrorBox = (_t, m) => note(`showErrorBox ${String(m).split('\n')[0]}`);
dialog.showMessageBox = async () => {
  note('showMessageBox refused');
  return { response: 1, checkboxChecked: false };
};
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize', 'moveTop', 'flashFrame'])
  BrowserWindow.prototype[k] = function () {};
function FakeTray() {
  const self = new Proxy(
    {},
    { get: (_t, k) => (k === 'isDestroyed' ? () => false : k === 'then' ? undefined : () => self) },
  );
  return self;
}
// PT_RENDER=osr: the windows are made with Electron's offscreen rendering (webPreferences.offscreen), never on a
// screen, painting at PT_FPS frames a second. A window that is only hidden gets about one frame a second (measured:
// requestAnimationFrame at 1 Hz, also with setBackgroundThrottling(false)), so xterm would draw once a second.
const RENDER = process.env.PT_RENDER || 'osr';
const FPS = Number(process.env.PT_FPS || 60);
class OsrWindow extends BrowserWindow {
  constructor(o = {}) {
    super({ ...o, show: false, webPreferences: { ...o.webPreferences, offscreen: true } });
    this.webContents.setFrameRate(FPS);
  }
}
const Win = RENDER === 'osr' ? OsrWindow : BrowserWindow;
const wrapped = new Proxy(electron, { get: (t, k) => (k === 'Tray' ? FakeTray : k === 'BrowserWindow' ? Win : t[k]) });
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? wrapped : load.call(this, request, ...rest);
};

const guard = require('../test/guard.cjs');
const APP = String(process.env.PT_APP);
const OUT = String(process.env.PT_OUT);
const MODE = process.env.PT_MODE || 'ready';
const SIDS = JSON.parse(process.env.PT_SIDS || '[]');
const KEYS = Number(process.env.PT_KEYS || 40);
const POURS = Number(process.env.PT_POURS || 3);
const TAG = process.env.PT_TAG || '';
const THROTTLE = process.env.PT_THROTTLE || 'off';
const now = () => performance.timeOrigin + performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (row) =>
  fs.appendFileSync(
    OUT,
    `${JSON.stringify({ label: process.env.PT_LABEL || '', tag: TAG, scenario: process.env.PT_KIND || '', mode: MODE, ...row })}\n`,
  );

setTimeout(() => {
  note('not done in 240 s');
  app.exit(1);
}, 240000).unref();

// --- the marks in the page (run there by executeJavaScript; no eval in the page, the CSP is not touched) ------------
function hook() {
  if (window.__pt) return 'again';
  const T = window.Terminal;
  if (!T || !T.prototype || typeof T.prototype.write !== 'function') return 'no Terminal';
  const now = () => performance.timeOrigin + performance.now();
  const W = T.prototype.write;
  const START = '@@KTERM-START@@';
  const END = '@@KTERM-END@@';
  /** @type {Map<any, { tail: string }>} */
  const seen = new Map();
  const st = { echo: null, pour: null };
  const paneOf = (t) => (t.element ? t.element.closest('[data-sid]') : null);
  const afterRender = (t, ms) =>
    new Promise((res) => {
      let done = false;
      const d = t.onRender(() => {
        if (done) return;
        done = true;
        d.dispose();
        res(now());
      });
      setTimeout(() => {
        if (done) return;
        done = true;
        d.dispose();
        res(0);
      }, ms);
    });
  const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res(now())));
  const termOf = (sid) =>
    [...seen.keys()].find((t) => {
      const p = paneOf(t);
      return p && p.dataset.sid === sid;
    });
  T.prototype.write = function (data, cb) {
    let e = seen.get(this);
    if (!e) seen.set(this, (e = { tail: '' }));
    let done = cb;
    if (typeof data === 'string') {
      const ec = st.echo;
      if (ec && ec.term === this && !ec.w && data.includes('~')) {
        ec.w = now();
        done = () => {
          ec.p = now();
          if (cb) cb();
          void afterRender(this, 2000).then((r) => {
            ec.r = r;
            void nextFrame().then((f) => {
              ec.f = f;
              ec.done = true;
            });
          });
        };
      }
      const pr = st.pour && st.pour.get(this);
      if (pr) {
        const s = e.tail + data;
        if (!pr.start && s.includes(START)) pr.start = now();
        if (pr.start && !pr.end_w) pr.chars += data.length;
        if (pr.start && !pr.end_w && s.includes(END)) {
          pr.end_w = now();
          done = () => {
            pr.end_p = now();
            if (cb) cb();
            void afterRender(this, 1000).then((r) => {
              pr.end_r = r;
              pr.done = true;
            });
          };
        }
      }
      e.tail = (e.tail + data).slice(-32);
    }
    return W.call(this, data, done);
  };
  addEventListener(
    'keydown',
    (ev) => {
      if (st.echo && ev.key === '~' && !st.echo.k) st.echo.k = now();
    },
    true,
  );
  const info = (t) => {
    const p = paneOf(t);
    const el = t.element;
    return {
      sid: p ? p.dataset.sid : '',
      visible: !!p && p.classList.contains('on'),
      renderer: !el ? '?' : el.querySelector('.xterm-rows') ? 'dom' : el.querySelector('canvas') ? 'webgl' : '?',
      cols: t.cols,
      rows: t.rows,
    };
  };
  window.__pt = {
    list: () => [...seen.keys()].map(info),
    // The screen of the terminal on the screen (the visible tab, else the first), in px, with its columns and rows.
    geom: () => {
      const ts = [...seen.keys()];
      const t = ts.find((x) => info(x).visible) || ts[0];
      const el = t && t.element && t.element.querySelector('.xterm-screen');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { cols: t.cols, rows: t.rows, w: r.width, h: r.height };
    },
    page: async () => {
      const a = now();
      let n = 0;
      await new Promise((res) => {
        const step = () => (++n >= 30 ? res() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      });
      return {
        visibility: document.visibilityState,
        hidden: document.hidden,
        raf_hz: Math.round((30 / (now() - a)) * 1000),
        dpr: devicePixelRatio,
        inner: [innerWidth, innerHeight],
      };
    },
    armEcho: (sid) => {
      const t = termOf(sid);
      if (!t) return false;
      t.focus();
      const ec = { term: t, k: 0, d: 0, w: 0, p: 0, r: 0, f: 0, done: false };
      const off = t.onData((x) => {
        if (x.includes('~') && !ec.d) {
          ec.d = now();
          off.dispose();
        }
      });
      st.echo = ec;
      return document.activeElement === t.textarea;
    },
    waitEcho: async (ms) => {
      const a = now();
      while (st.echo && !st.echo.done && now() - a < ms) await new Promise((r) => setTimeout(r, 2));
      const ec = st.echo;
      st.echo = null;
      if (!ec) return null;
      const { term, ...row } = ec;
      return { ...row, ...info(term) };
    },
    armPour: (sids) => {
      st.pour = new Map();
      for (const sid of sids) {
        const t = termOf(sid);
        if (!t) return false;
        // The tail of the last pour ends with its end mark: kept, it would end this pour at its first chunk.
        seen.get(t).tail = '';
        st.pour.set(t, { sid, start: 0, chars: 0, end_w: 0, end_p: 0, end_r: 0, done: false });
      }
      return true;
    },
    waitPour: async (ms) => {
      const a = now();
      const all = () => [...st.pour.values()].every((x) => x.done);
      while (!all() && now() - a < ms) await new Promise((r) => setTimeout(r, 5));
      const rows = [...st.pour.entries()].map(([t, x]) => ({ ...x, ...info(t) }));
      st.pour = null;
      return rows;
    },
  };
  return 'ok';
}

// --- the window ------------------------------------------------------------------------------------------------------
let page = null;
let hooked = null;
app.on('web-contents-created', (_e, wc) => {
  wc.on('dom-ready', () => {
    if (page || !side.isProjectPage(wc.getURL())) return;
    page = wc;
    if (THROTTLE === 'off') wc.setBackgroundThrottling(false);
    hooked = wc.executeJavaScript(`(${hook.toString()})()`).then(
      (r) => {
        note(`hook ${r}`);
        return r;
      },
      (e) => {
        note(`hook failed ${e}`);
        return 'failed';
      },
    );
  });
});

const cpu = () => {
  const m = app.getAppMetrics();
  const pid = page && !page.isDestroyed() ? page.getOSProcessId() : 0;
  const of = (f) => m.filter(f).reduce((a, x) => a + (x.cpu.cumulativeCPUUsage || 0), 0);
  return {
    renderer: of((x) => x.pid === pid),
    browser: of((x) => x.type === 'Browser'),
    gpu: of((x) => x.type === 'GPU'),
  };
};
const cpuMs = (a, b) => ({
  cpu_renderer_ms: Math.round((b.renderer - a.renderer) * 1000),
  cpu_main_ms: Math.round((b.browser - a.browser) * 1000),
  cpu_gpu_ms: Math.round((b.gpu - a.gpu) * 1000),
});

/**
 * Both sides are measured at the same cols x rows (side.WANT): the page of a side has other panels, so the window is set from outside
 * until the visible terminal is that size. Not reached in 8 steps: an error, and the verdict then says no (perf-term-sum.cjs compares the sizes of the sides, and of each tab).
 */
async function sizeTerminal() {
  const win = BrowserWindow.fromWebContents(page);
  if (!win) throw new Error('size: no window of the page');
  for (let i = 0; i < 8; i++) {
    const g = await page.executeJavaScript('__pt.geom()');
    if (!g) throw new Error('size: no terminal on the screen');
    const have = { cols: g.cols, rows: g.rows };
    const cell = side.cellOf({ w: g.w, h: g.h }, have);
    if (!cell) throw new Error('size: the screen of the terminal has no size');
    const [w, h] = win.getContentSize();
    const step = side.sizeStep(have, cell, { w, h });
    if (!step) {
      note(`size ${have.cols}x${have.rows} after ${i} steps`);
      await sleep(500);
      return;
    }
    win.setContentSize(step.w, step.h);
    await sleep(700);
  }
  throw new Error(`size: not ${side.WANT.cols}x${side.WANT.rows} after 8 steps`);
}

async function measure() {
  for (let i = 0; i < 600 && !hooked; i++) await sleep(100);
  if (!hooked || (await hooked) !== 'ok') throw new Error(`no hook: ${hooked ? await hooked : 'no project page'}`);
  const js = (code) => page.executeJavaScript(code);
  // This client only writes keys into the tabs; it stops nothing, so the rule is that of any client of a test pipe.
  guard.assertIsolated(
    { pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA, appdata: process.env.APPDATA },
    'perf-term-main',
  );
  const client = require(path.join(APP, 'daemon', 'client.js'));
  const c = await client.connect({ role: 'client', name: 'perf-term' });
  if (!c) throw new Error('no daemon');
  // Every tab of the project prints something, so that its xterm writes and the marks know it.
  const want = SIDS.map((s) => s.sid);
  let list = [];
  for (let i = 0; i < 100; i++) {
    for (const s of SIDS) c.send('write', { sid: s.sid, data: s.ping });
    await sleep(300);
    list = await js('__pt.list()');
    if (want.every((sid) => list.some((x) => x.sid === sid))) break;
  }
  const missing = want.filter((sid) => !list.some((x) => x.sid === sid));
  if (missing.length) throw new Error(`tabs not on the page: ${missing.join(' ')}`);
  await sizeTerminal();
  await sleep(1500);
  put({
    kind: 'page',
    render: RENDER,
    fps: FPS,
    throttle: THROTTLE,
    ...(await js('__pt.page()')),
    tabs: await js('__pt.list()'),
  });

  if (MODE === 'echo') {
    const sid = SIDS[0].sid;
    for (let i = 0; i < KEYS; i++) {
      const focused = await js(`__pt.armEcho(${JSON.stringify(sid)})`);
      const t0 = now();
      page.sendInputEvent({ type: 'keyDown', keyCode: '~' });
      page.sendInputEvent({ type: 'char', keyCode: '~' });
      page.sendInputEvent({ type: 'keyUp', keyCode: '~' });
      const r = await js('__pt.waitEcho(3000)');
      put({ kind: 'echo', i: i + 1, focused, t0, ...r });
      // The echo is erased again, so the line of the shell stays short; the erase prints no «~».
      c.send('write', { sid, data: '\b' });
      await sleep(150 + Math.round(Math.random() * 100));
    }
  }
  if (MODE === 'pour') {
    const sids = SIDS.map((s) => s.sid);
    for (let i = 0; i < POURS; i++) {
      if (!(await js(`__pt.armPour(${JSON.stringify(sids)})`))) throw new Error('pour: a tab is not known');
      const a = cpu();
      const trig = now();
      for (const sid of sids) c.send('write', { sid, data: 'g' });
      const rows = await js('__pt.waitPour(120000)');
      const b = cpu();
      put({ kind: 'pour', i: i + 1, trig, tabs: rows, ...cpuMs(a, b) });
      await sleep(2000);
    }
  }
  c.close();
}

let first = false;
app.on('browser-window-created', (_e, w) => {
  if (first) return;
  first = true;
  w.once('ready-to-show', () => {
    note('ready-to-show');
    if (MODE === 'ready') {
      setTimeout(() => app.quit(), 3000);
      return;
    }
    measure().then(
      () => {
        note('measured, quit');
        app.quit();
      },
      (e) => {
        note(`measure failed ${String((e && e.stack) || e).split('\n')[0]}`);
        put({ kind: 'error', error: String((e && e.message) || e) });
        app.exit(1);
      },
    );
  });
});
app.on('quit', () => note('quit'));
{
  const entry = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).main || 'main/main.js';
  require(path.join(APP, entry));
}
