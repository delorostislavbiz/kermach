// The workbench (docs/plan-migration-05.md §2.10, docs/renderer-design.md §8.3): `pnpm run workbench` (`vp dev -c
// renderer/next/vite.dev.config.ts`) serves renderer/next/ on loopback with DevToolsVite: the overlay, hot reload, the
// MCP server on http://127.0.0.1:4774/mcp for the executor's own session, and the `Case`s of src/**/*.cases.ts at
// /__workbench/<Component>/<key>. Development only: the build (vite.config.ts) has no devtools, and the app's windows
// always load the built pages, never this server.
import { DevToolsVite } from '@effect/ui-devtools/node';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  // dispatch stays off (plan §2.10): an agent reads the state, it does not send messages.
  plugins: [
    DevToolsVite.plugin({ overlay: true, hot: true, dispatch: false, workbench: { cases: '/src/**/*.cases.ts' } }),
  ],
});
