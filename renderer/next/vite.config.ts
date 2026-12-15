// The build of the two new pages (docs/plan-migration-05.md S4, docs/renderer-design.md §8.1): Vite through Vite+, ESM,
// into renderer/dist/, which the scheme kermach-app://app/renderer/ serves. `pnpm run build:renderer` runs it; so do
// `pnpm run build` and build/stage.mts. No entry of this build imports @effect/ui-devtools: the workbench has its own
// config (vite.dev.config.ts) and is never built.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('.'),
  // Relative addresses: each page loads its chunks from the same folder of the scheme.
  base: './',
  build: {
    outDir: here('../dist'),
    emptyOutDir: true,
    target: 'es2023',
    // Chromium has modulepreload; the polyfill would fetch() the chunks, and connect-src is 'none'.
    modulePreload: { polyfill: false },
    // Source maps only with `pnpm run build:dev` (--sourcemap); they are never staged (docs/main-design.md §3.7).
    sourcemap: false,
    rollupOptions: {
      input: { project: here('project.html'), projects: here('projects.html') },
    },
  },
});
