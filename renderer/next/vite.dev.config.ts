// The workbench of docs/answers-05-outline.md §3.13: `vp dev -c renderer/next/vite.dev.config.ts` serves
// renderer/next/ on loopback with DevToolsVite, which adds the overlay and starts the MCP server on
// http://127.0.0.1:4774/mcp. Development only: vite.config.ts (the build) has no devtools.
import { DevToolsVite } from '@effect/ui-devtools/node';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  // dispatch stays off (§3.13 safe defaults): agents read, they do not send messages.
  plugins: [DevToolsVite.plugin({ overlay: true, hot: true, dispatch: false })],
});
