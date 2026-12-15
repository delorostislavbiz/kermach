// The spike's project page (docs/answers-05-outline.md §6 (2)): an Effect UI mount over the adapter, xterm and its
// WebGL addon from the bundle, a user plugin's Worker, and the CSP checks. Served from kermach-app://app.
import { Effect, Layer, Schema } from 'effect';
import { AsyncResult, Reactivity } from 'effect/reactivity';
import { BrowserHost, Html } from 'effect/ui/html';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { ChangeEvents } from './adapter/bridge.ts';
import { TermList, TermListUnkeyed, TerminalsClient } from './adapter/terminals.ts';
import { common, spike } from './checks.ts';

const r = spike.results;

// One list per query: the probe reads data-sids after it creates a tab.
const Terms = Html.component({
  name: 'Terms',
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: {
    keyed: { query: TermList, args: () => ({}) },
    unkeyed: { query: TermListUnkeyed, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div(
      ...(['keyed', 'unkeyed'] as const).map((name) =>
        AsyncResult.match(h.queries[name], {
          onInitial: () => h.p.attr('id', name).attr('data-state', 'initial').children('…'),
          onFailure: ({ cause }) => h.p.attr('id', name).attr('data-state', 'failure').children(String(cause)),
          onSuccess: ({ value }) =>
            h.ul
              .attr('id', name)
              .attr('data-state', 'success')
              .attr('data-sids', value.sessions.map((s) => s.sid).join(','))
              .children(value.sessions.map((s) => h.li.key(s.sid).children(s.sid))),
        }),
      ),
    ),
});

const Queries = Layer.mergeAll(TermList.layer, TermListUnkeyed.layer).pipe(Layer.provide(TerminalsClient.layer));
const App = Layer.mergeAll(
  Layer.suspend(() => BrowserHost.mount(Terms, {}, document.getElementById('app')!)).pipe(Layer.provide(Queries)),
  ChangeEvents,
).pipe(Layer.provide(Reactivity.layer));
Effect.runFork(Layer.launch(App));

/** xterm and its addons, from the bundle (not /node_modules/@xterm/ of the scheme). */
function terminal(): void {
  try {
    const t = new Terminal({ cols: 80, rows: 10, allowProposedApi: true });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(document.getElementById('term')!);
    r.xterm = 'opened';
    r.webglModule = typeof WebglAddon;
    try {
      const gl = new WebglAddon();
      gl.onContextLoss(() => (r.webglLost = true));
      t.loadAddon(gl);
      r.webglContext = 'loaded';
    } catch (e) {
      r.webglContext = `failed: ${String(e)}`;
    }
    r.webglCanvas = document.querySelectorAll('#term canvas').length;
    t.write('spike \x1b[32mgreen\x1b[0m', () => (r.xtermParsed = t.buffer.active.getLine(0)?.translateToString(true)));
  } catch (e) {
    r.xterm = `failed: ${String(e)}`;
  }
}

/** A user plugin's Worker, made as project-page.js loadOwn makes it (t1400): blob: with importScripts of plugin-worker.js. */
function worker(): Promise<void> {
  return new Promise((done) => {
    const logs: string[] = [];
    r.worker = { logs };
    const src = new URL('../plugin-worker.js', location.href).href;
    const url = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(src)});`], { type: 'text/javascript' }));
    let wk: Worker;
    try {
      wk = new Worker(url);
    } catch (e) {
      r.worker = { failed: String(e) };
      return done();
    }
    const finish = () => setTimeout(done, 500);
    const timer = setTimeout(() => {
      logs.push('timeout');
      done();
    }, 8000);
    wk.onerror = (ev) => {
      ev.preventDefault();
      logs.push(`onerror: ${ev.message}`);
    };
    wk.onmessage = (ev: MessageEvent<{ t?: string; m?: string; ok?: boolean; setup?: boolean }>) => {
      const d = ev.data;
      if (d.t === 'log') logs.push(`log: ${d.m}`);
      else if (d.t === 'ready') {
        logs.push(`ready setup=${d.setup}`);
        wk.postMessage({ t: 'start' });
      } else if (d.t === 'started') {
        logs.push(`started ok=${d.ok}`);
        clearTimeout(timer);
        finish();
      } else if (d.t === 'failed') {
        logs.push('failed');
        clearTimeout(timer);
        finish();
      }
    };
    wk.postMessage({ t: 'load', url: `${location.origin}/own/spike-own/plugin.js`, id: 'spike-own', project: {} });
  });
}

void (async () => {
  terminal();
  await common();
  await worker();
  spike.done = true;
})();
