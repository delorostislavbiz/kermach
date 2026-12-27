import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// src/index.ts
/** Vite has to know its port before it starts, because the page is told about it. */
const freePort = async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  await once(server, 'close');
  if (address === null || typeof address === 'string') throw new Error('No port to listen on.');
  return address.port;
};
/**
 * Starts the app in Electron with Effect UI's devtools: the inspector on the page, the MCP
 * server for agents and live edits. The window keeps its address, only the files behind it
 * come from Vite. Ends when the app ends, with its exit code.
 */
const dev = async (options) => {
  const { page, configFile, args = ['.'], env = process.env, devtools } = options;
  const { protocol, host, pathname: base } = new URL(page);
  const origin = `${protocol}//${host}`;
  if (host === '' || !base.endsWith('/'))
    throw new TypeError(`"page" is a folder, such as my-app://app/dist/. This is not: ${page}`);
  const app = createRequire(resolve('package.json'));
  const load = async (name) => import(pathToFileURL(app.resolve(name)).href);
  const electron = app('electron');
  const vite = await load('vite');
  const effect = await load('@effect/ui-devtools/node');
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const plugin = effect.DevToolsVite.plugin(devtools);
  const server = await vite.createServer({
    ...(configFile !== void 0 && { configFile }),
    base,
    appType: 'mpa',
    clearScreen: false,
    cacheDir: resolve('node_modules/.vite/electron-effect-ui-devtools'),
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      open: false,
      hmr: {
        protocol: 'ws',
        host: '127.0.0.1',
        port,
        clientPort: port,
      },
      proxy: {
        '^/(log|control)$': {
          target: effect.DevToolsServer.url(devtools),
          ws: true,
          rewriteWsOrigin: true,
          bypass: ({ headers }) => (headers.origin === origin ? void 0 : false),
        },
      },
    },
    optimizeDeps: { include: ['@effect/ui-devtools'] },
    plugins: [
      {
        ...plugin,
        transformIndexHtml: async () =>
          (await plugin.transformIndexHtml()).map((tag) =>
            tag.tag === 'meta'
              ? {
                  ...tag,
                  attrs: {
                    ...tag.attrs,
                    content: JSON.stringify({
                      ...JSON.parse(tag.attrs['content'] ?? ''),
                      url,
                    }),
                  },
                }
              : tag,
          ),
      },
    ],
  });
  try {
    if (server.config.plugins.filter(({ name }) => name === plugin.name).length > 1)
      throw new Error(
        'Take DevToolsVite.plugin() out of your Vite config. dev() brings it, with the options in "devtools".',
      );
    await server.listen();
    const register = fileURLToPath(new URL('./register.cjs', import.meta.url));
    const child = spawn(electron, ['-r', register, ...args], {
      env: {
        ...env,
        ELECTRON_EFFECT_UI_DEVTOOLS: JSON.stringify({
          page: origin + base,
          vite: url,
        }),
      },
      stdio: 'inherit',
    });
    const pass = (signal) => {
      if (signal === 'SIGTERM' || !process.stdin.isTTY) child.kill(signal);
    };
    const signals = process.platform === 'win32' ? [] : ['SIGINT', 'SIGTERM', 'SIGHUP'];
    for (const signal of signals) process.on(signal, pass);
    try {
      const [code] = await once(child, 'exit');
      return code ?? 1;
    } finally {
      for (const signal of signals) process.off(signal, pass);
    }
  } finally {
    await server.close();
  }
};
export { dev };
