let electron = require('electron');
// src/register.ts
const name = 'ELECTRON_EFFECT_UI_DEVTOOLS';
/** Lets a page with this policy connect to `address` too, and changes nothing else in it. */
const allow = (policy, address) =>
  policy
    .split(',')
    .map((one) => {
      const rules = one.split(';').flatMap((rule) => rule.trim() || []);
      const at = rules.findIndex((rule) => /^connect-src(\s|$)/i.test(rule));
      const rule = rules[at] ?? rules.find((other) => /^default-src(\s|$)/i.test(other));
      if (rule === void 0) return one;
      const next = [
        'connect-src',
        ...rule
          .split(/\s+/)
          .slice(1)
          .filter((source) => !/^'none'$/i.test(source)),
        address,
      ].join(' ');
      return (at < 0 ? [...rules, next] : rules.with(at, next)).join('; ');
    })
    .join(', ');
/** The same for the policies in the page's own `<meta>` tags. */
const allowInMeta = (html, address) =>
  html.replace(/<meta\b[^>]*>/gi, (tag) =>
    /\bhttp-equiv\s*=\s*["']?content-security-policy\b/i.test(tag)
      ? tag.replace(/(\bcontent\s*=\s*")([^"]*)/i, (_, start, policy) => start + allow(policy, address))
      : tag,
  );
const isPage = ({ headers }) => headers.get('content-type')?.startsWith('text/html');
/** Answers for the folder `page` from Vite, and for everything else from the app as before. */
const withVite = (handler, page, vite) => async (request) => {
  if (request.method !== 'GET' || !request.url.startsWith(page)) return handler(request);
  const { pathname, search } = new URL(request.url);
  const ask = (path) => fetch(vite + path, { headers: request.headers });
  let answer = await ask(pathname + search);
  if (answer.status !== 404 && !isPage(answer)) return answer;
  const own = await handler(request);
  if (answer.status === 404) {
    if (!own.ok || !isPage(own) || pathname.endsWith('.html')) return own;
    answer = await ask(new URL(page).pathname);
    if (!answer.ok) return own;
  }
  await own.body?.cancel();
  const headers = new Headers(own.headers);
  for (const header of ['content-encoding', 'content-length', 'etag', 'last-modified']) headers.delete(header);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-store');
  const socket = vite.replace('http', 'ws');
  for (const header of ['content-security-policy', 'content-security-policy-report-only']) {
    const policy = headers.get(header);
    if (policy !== null) headers.set(header, allow(policy, socket));
  }
  return new Response(allowInMeta(await answer.text(), socket), {
    status: answer.status,
    headers,
  });
};
if (electron.app.isPackaged) throw new Error('electron-effect-ui-devtools is for development only.');
process.argv.splice(1, 2);
const settings = process.env[name];
delete process.env[name];
if (settings !== void 0) {
  const { page, vite } = JSON.parse(settings);
  electron.app.on('session-created', ({ protocol }) => {
    const handle = protocol.handle.bind(protocol);
    protocol.handle = (scheme, handler) =>
      handle(scheme, page.startsWith(`${scheme}:`) ? withVite(handler, page, vite) : handler);
  });
}
