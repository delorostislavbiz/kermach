// The workbench (docs/plan-migration-05.md §2.10, docs/renderer-design.md §8.3): `pnpm run workbench` (`vp dev -c
// renderer/next/vite.dev.config.ts`) serves renderer/next/ on loopback with DevToolsVite: the overlay, hot reload, the
// MCP server on http://127.0.0.1:4774/mcp for the executor's own session, and the `Case`s of src/**/*.cases.ts at
// /__workbench/<Component>/<key>. Development only: the build (vite.config.ts) has no devtools, and the app's windows
// always load the built pages, never this server. The look is that of the built pages (vite.dev.sheets.ts): the same sheets
// in the same order, for workbench.html (the projects page), workbench-project.html (the project page) and every Case. The
// theme is chosen on the page or by `?theme=` in the address (src/workbench-setup.ts).
import { DevToolsVite } from '@effect/ui-devtools/node';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';
import { legacySheets } from './vite.dev.sheets.ts';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  // dispatch stays off (plan §2.10): an agent reads the state, it does not send messages.
  plugins: [
    legacySheets(),
    DevToolsVite.plugin({
      overlay: true,
      hot: true,
      dispatch: false,
      workbench: { setup: '/src/workbench-setup.ts', cases: '/src/**/*.cases.ts' },
    }),
  ],
});
