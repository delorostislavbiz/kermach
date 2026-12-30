// Terminals in the made-up browser of terminal-web.mts, with the modules of the page (renderer/next/src/terminal/;
// docs/renderer-inventory.md X3, X12).
import { vi } from 'vite-plus/test';
import { fit } from '../../renderer/next/src/terminal/fit.ts';
import { redraw } from '../../renderer/next/src/terminal/redraw.ts';
import { makeSwitchTime } from '../../renderer/next/src/terminal/switch-time.ts';
import { makeTexture } from '../../renderer/next/src/terminal/texture.ts';
import { makeGl, type GlOfTab } from '../../renderer/next/src/terminal/webgl.ts';
import { state, web } from './terminal-web.mts';

export const paneOf = (name: string): any => ({
  name,
  style: { width: '800px', height: '400px' },
  clientWidth: 800,
  clientHeight: 400,
  isConnected: true,
  addEventListener: () => {},
  remove() {
    this.isConnected = false;
  },
});
type TabOfWindow = {
  readonly term: any;
  readonly pane: any;
  readonly show: (on: boolean) => void;
  readonly renderer: () => string;
  readonly close: () => void;
  /** Ctrl+Shift+R, as far as the window goes: the page is told to attach («<name> attach»). */
  readonly redraw: () => void;
  readonly setFont: (px: number) => void;
};
export type Tab = TabOfWindow;
export type Window = { readonly open: (name: string, on: boolean, font?: number) => Tab; readonly time: () => any };

/** The window of the page: what the island does with the modules. */
export const newWindow = (): Window => {
  const time = makeSwitchTime();
  const texture = makeTexture(time.step);
  const gl = makeGl({ texture, step: time.step });
  texture.watch();
  return {
    time: time.last,
    open: (name, on, font = 16) => {
      const pane = paneOf(name);
      const term: any = new web.Term({ fontSize: font });
      term.onResize(({ cols, rows }: any) => state.told.push(`${name} ${cols}x${rows}`));
      term.open(pane);
      let own: GlOfTab | null = null;
      const refit = () => fit(term, own?.cell);
      own = gl.of(term, { on, log: (line) => state.told.push(line), refit });
      refit();
      const tab = own;
      const { renderer, show, closed } = tab;
      term.onRender(time.drawn);
      return {
        term,
        pane,
        renderer,
        show: (next) => {
          if (next && !pane.on) time.begin((line) => state.told.push(line));
          pane.on = next;
          show(next);
        },
        redraw: () => redraw(tab, texture, () => state.told.push(`${name} attach`)),
        setFont: (px) => {
          term.options.fontSize = px;
          refit();
          texture.clearAll();
        },
        close: () => {
          term.dispose();
          closed();
          pane.remove();
        },
      };
    },
  };
};

/** Lets the microtasks and the timers of `ms` run. */
export const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** Only `at` is on the screen. */
export const showOnly = (tabs: readonly Tab[], at: number) => tabs.forEach((t, i) => t.show(i === at));
