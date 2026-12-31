// The ports of the two development tools on 127.0.0.1: the workbench (vite.dev.config.ts) and the app on Vite
// (scripts/dev.mjs). Each can be set, so that two trees run at once, or a tool beside a program that has its port. With
// nothing set they are the usual ones. Development only: the build (vite.config.ts) does not import this file.
//
//   KERMACH_WORKBENCH_PORT           5174   the pages of the workbench
//   KERMACH_WORKBENCH_DEVTOOLS_PORT  4774   its devtools and their MCP server
//   KERMACH_DEV_DEVTOOLS_PORT        4775   the devtools and the MCP server of scripts/dev.mjs
type Env = Readonly<Record<string, string | undefined>>;

const PORTS = {
  workbench: ['KERMACH_WORKBENCH_PORT', 5174],
  workbenchDevtools: ['KERMACH_WORKBENCH_DEVTOOLS_PORT', 4774],
  devDevtools: ['KERMACH_DEV_DEVTOOLS_PORT', 4775],
} as const;

/** The port its variable names, or the usual one. Anything but a port is an error that names the variable. */
export const portOf = (tool: keyof typeof PORTS, env: Env): number => {
  const [name, usual] = PORTS[tool];
  const given = env[name];
  if (given === undefined || given === '') return usual;
  const port = Number(given);
  if (!/^\d+$/.test(given) || port < 1 || port > 65535)
    throw new Error(`${name}=${given}: a port is a whole number from 1 to 65535`);
  return port;
};

const connect = (page: number, devtools: number): string =>
  `connect-src 'self' ws://127.0.0.1:${page} http://127.0.0.1:${devtools} ws://127.0.0.1:${devtools}`;
const USUAL = connect(PORTS.workbench[1], PORTS.workbenchDevtools[1]);

/**
 * The CSP of workbench.html and workbench-project.html names the usual ports in the file. When others are set, the page is
 * served with those in their place, and with nothing else changed. A page without that text (a `Case`) stays as it is.
 */
export const workbenchCsp = (page: number, devtools: number) => ({
  name: 'kermach:workbench-csp',
  apply: 'serve' as const,
  transformIndexHtml: {
    order: 'pre' as const,
    handler: (html: string): string => html.replace(USUAL, connect(page, devtools)),
  },
});
