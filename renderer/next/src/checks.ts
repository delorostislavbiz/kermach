// The spike's CSP checks, run in each new page. Each result goes into window.__spike, which the probe reads through
// executeJavaScript. Each refusal check is paired with the event that proves the CSP refused it.
type Results = Record<string, unknown>;
declare global {
  interface Window {
    __spike?: { results: Results; violations: Array<{ directive: string; blocked: string }>; done: boolean };
  }
}

export const spike = (() => {
  const s = { results: {} as Results, violations: [] as Array<{ directive: string; blocked: string }>, done: false };
  window.__spike = s;
  document.addEventListener('securitypolicyviolation', (e) =>
    s.violations.push({ directive: e.effectiveDirective || e.violatedDirective, blocked: e.blockedURI }),
  );
  return s;
})();

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The checks both pages share. */
export async function common(): Promise<void> {
  const r = spike.results;
  // A chunk of its own.
  try {
    r.chunk = (await import('./lazy.ts')).lazyMark;
  } catch (e) {
    r.chunk = `failed: ${String(e)}`;
  }
  // No eval: the CSP has no 'unsafe-eval'.
  try {
    // eslint-disable-next-line no-eval
    r.eval = `ran: ${String((0, eval)('1+1'))}`;
  } catch (e) {
    r.eval = `refused: ${(e as Error).name}`;
  }
  try {
    r.newFunction = `ran: ${String(new Function('return 2')())}`;
  } catch (e) {
    r.newFunction = `refused: ${(e as Error).name}`;
  }
  // connect-src 'none': a fetch of the page's own origin is refused.
  try {
    const res = await fetch(new URL('../theme.css', location.href).href);
    r.fetchSelf = `ran: ${res.status}`;
  } catch (e) {
    r.fetchSelf = `refused: ${(e as Error).name}`;
  }
  // import() over the network.
  try {
    const net: string = 'https://example.invalid/x.js';
    await import(/* @vite-ignore */ net);
    r.importNet = 'ran';
  } catch (e) {
    r.importNet = `refused: ${(e as Error).name}`;
  }
  // import() of a file from disk.
  try {
    const disk: string = 'file:///C:/Windows/win.ini';
    await import(/* @vite-ignore */ disk);
    r.importFile = 'ran';
  } catch (e) {
    r.importFile = `refused: ${(e as Error).name}`;
  }
  // No Node in the page.
  r.node = {
    require: typeof (globalThis as { require?: unknown }).require,
    process: typeof (globalThis as { process?: unknown }).process,
    module: typeof (globalThis as { module?: unknown }).module,
  };
  r.origin = location.origin;
  r.href = location.href;
  await settle(200);
}
