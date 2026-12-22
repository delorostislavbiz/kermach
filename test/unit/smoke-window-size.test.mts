// What the size check of the Projects pages (test/smoke/pages-list.cjs) says when it fails (issue #230): the width it
// wanted, what the page and the window had before and at the end, how long it waited and whether `resize` came. So that
// a log of CI tells a window that kept its size from a page that was not told. The condition of the wait is pinned here.
// A page whose renderer Chromium holds hidden gets neither `resize` nor a frame (#230): the failure says so too.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const { sizeTo } = createRequire(import.meta.url)('../smoke/window-size.cjs');

/**
 * A made-up hidden window: `widths` are the innerWidth the page reports after the size is set, one per read, then the
 * last stays; `event` — the page's `resize` comes (its flag is set at once, its 50 ms mark too).
 */
async function run(o: {
  before?: number;
  widths: number[];
  event?: boolean;
  window?: [number, number];
  visibility?: 'visible' | 'hidden';
  frame?: boolean;
}) {
  let now = 0;
  let reads = 0;
  let set: [number, number] | null = null;
  const page = { innerWidth: o.before ?? 1014, __resized: 0, __resizeHeard: 0 };
  const js = async (code: string) => {
    now += 2;
    if (code.includes('addEventListener')) {
      page.__resized = 0;
      page.__resizeHeard = 0;
      return page.innerWidth;
    }
    if (set) {
      page.innerWidth = o.widths[Math.min(reads++, o.widths.length - 1)];
      if (o.event && page.innerWidth !== (o.before ?? 1014)) page.__resized = page.__resizeHeard = 1;
    }
    // The page's own expressions, read on the made-up state.
    const near = /^Math\.abs\(innerWidth - (\d+)\) <= 2$/.exec(code);
    if (near) return Math.abs(page.innerWidth - Number(near[1])) <= 2;
    if (code === 'innerWidth') return page.innerWidth;
    if (code === 'window.__resized === 1') return page.__resized === 1;
    if (code === 'window.__framed === 1') return o.frame ?? true;
    if (code === 'window.__resizeHeard === 1') return page.__resizeHeard === 1;
    if (code === 'document.visibilityState') return o.visibility ?? 'visible';
    throw new Error(`the made-up page does not know: ${code}`);
  };
  const until = async (fn: () => Promise<unknown>, tries: number) => {
    for (let i = 0; i < tries; i++) {
      const v = await fn();
      if (v) return v;
      now += 100;
    }
    return null;
  };
  const win = {
    setContentSize: (w: number, h: number) => void (set = [w, h]),
    getContentSize: () => (set && o.window ? o.window : (set ?? [o.before ?? 1014, 720])),
  };
  const r: { ok: boolean; extra: string } = await sizeTo(760, 720, { js, win, until, now: () => now });
  return r;
}

describe('the size check of the Projects pages', () => {
  it('is green when the page takes the width and hears `resize`, and says nothing', async () => {
    expect(await run({ widths: [1014, 760], event: true })).toEqual({ ok: true, extra: '' });
  });
  it('a scaled screen may round the width by 2 px', async () => {
    expect((await run({ widths: [761], event: true })).ok).toBe(true);
  });
  it('the width it had already needs no `resize`', async () => {
    expect(await run({ before: 760, widths: [760] })).toEqual({ ok: true, extra: '' });
  });
  it('a window that keeps its size: what it wanted, what the page and the window had, the time, no resize', async () => {
    const r = await run({ widths: [1014], window: [760, 720] });
    expect(r.ok).toBe(false);
    expect(r.extra).toBe(
      'wanted 760x720; the page: innerWidth 1014 before, 1014 at the end; the window: 1014x720 before, 760x720 at the end; ' +
        'waited 6.1 s, 60 reads for the width; resize did not come; an animation frame came; the page is visible',
    );
  });
  it('the width came but the page did not hear `resize`: said so, after the second wait too', async () => {
    const r = await run({ widths: [760], event: false });
    expect(r.ok).toBe(false);
    expect(r.extra).toMatch(
      /innerWidth 1014 before, 760 at the end; .*; waited \d+\.\d s, 1 read for the width; resize did not come; an animation frame came; the page is visible$/,
    );
  });
  it('a page that Chromium holds hidden: the failure says the page is hidden (#230)', async () => {
    const r = await run({ widths: [1014], window: [760, 720], visibility: 'hidden' });
    expect(r.ok).toBe(false);
    expect(r.extra).toMatch(/resize did not come; an animation frame came; the page is hidden$/);
  });
  it('a page that got no animation frame while it was waited for: the failure says so (#230)', async () => {
    const r = await run({ widths: [1014], window: [760, 720], frame: false });
    expect(r.extra).toMatch(/resize did not come; no animation frame came; the page is visible$/);
  });
  it('pages-list.cjs uses it, and says what it saw where it fails', () => {
    const src = readFileSync(new URL('../smoke/pages-list.cjs', import.meta.url), 'utf8');
    expect(src).toContain("require('./window-size.cjs')");
    expect(src).not.toMatch(/w\.setContentSize\(width, HEIGHT\)/);
    expect(src).toMatch(/check\(of\('sized'\), false, sized\.extra\)/);
    expect(src).toMatch(/not sized \(\$\{sized\.extra\}\)/);
    // A size is an object, always true: each use reads its `ok`, and a failed size is said with what it saw.
    expect(src).not.toMatch(/\(await size\(width\)\)\s*&&/);
    expect(src).toMatch(/const ready = sized\.ok && \(await give\(name\)\);/);
    expect(src).toMatch(/`ready \$\{!!ready\}\$\{sized\.ok \? '' : ` \(\$\{sized\.extra\}\)`\}, settled/);
    // The renderer of the hidden window draws as a shown one's does, before the first size of run() (#230).
    const keep = src.indexOf('w.webContents.setBackgroundThrottling(false);');
    expect(keep).toBeGreaterThan(src.indexOf('const size = (width) => sizeTo('));
    expect(keep).toBeLessThan(src.indexOf('// The width at which "New group"'));
  });
});
