// The time of a switch to another tab, step by step (docs/renderer-inventory.md X3: t1687), ported from
// renderer/terminal.js (`KermachSwitch`). A switch longer than 300 ms writes one line to the journal: the only way to see
// the numbers of a person's window. Nothing is measured but for that line.
// The steps before the frame are timed around their own code. «отрисовка» goes from the start of the frame to the end of
// the drawing of xterm (the letter texture is filled in it), «кадр» from there to the next frame.

const SLOW = 300;

type Count = { readonly t0: number; readonly steps: Record<string, number>; frame: number; drawn: number };
/** The last switch that was counted to its end. */
export type Switched = {
  readonly ms: number;
  readonly drawnMs: number;
  readonly steps: Readonly<Record<string, number>>;
};

export const makeSwitchTime = () => {
  let now: Count | null = null;
  let last: Switched | null = null;
  const hidden = (): boolean => document.visibilityState === 'hidden';
  const end = (c: Count, log: (line: string) => void): void => {
    now = null;
    const at = performance.now();
    if (hidden()) return;
    const known = Object.values(c.steps).reduce((a, b) => a + b, 0);
    const drawnAt = c.drawn || c.frame;
    const steps = {
      ...c.steps,
      'до кадра': c.frame - c.t0 - known,
      отрисовка: drawnAt - c.frame,
      кадр: at - drawnAt,
    };
    const ms = at - c.t0;
    last = { ms, drawnMs: drawnAt - c.t0, steps };
    if (ms <= SLOW) return;
    const said = Object.entries(steps).map(([name, v]) => `${name} ${Math.round(v)}`);
    log(`переключение вкладки: ${Math.round(ms)} мс (${said.join(', ')})`);
  };
  return {
    last: (): Switched | null => last,
    /**
     * Another tab is on the screen from now on. A minimized window draws no frames, so there it is not counted.
     * @param asked when the page was asked for the tab (`performance.now()`), 0 when nobody asked
     */
    begin: (log: (line: string) => void, asked = 0): void => {
      now = null;
      if (hidden()) return;
      const at = performance.now();
      const c: Count = { t0: asked || at, steps: asked ? { 'показ панели': at - asked } : {}, frame: 0, drawn: 0 };
      now = c;
      requestAnimationFrame(() => {
        if (now !== c) return;
        c.frame = performance.now();
        requestAnimationFrame(() => {
          if (now === c) end(c, log);
        });
      });
    },
    /** A step of the switch; it only runs when nothing is counted. */
    step: <T>(name: string, run: () => T): T => {
      const c = now;
      if (!c || c.frame) return run();
      const from = performance.now();
      try {
        return run();
      } finally {
        c.steps[name] = (c.steps[name] ?? 0) + performance.now() - from;
      }
    },
    /** A terminal has drawn its rows. */
    drawn: (): void => {
      if (now?.frame) now.drawn = performance.now();
    },
  };
};
export type SwitchTime = ReturnType<typeof makeSwitchTime>;
