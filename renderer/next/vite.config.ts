// The spike's renderer build (docs/answers-05-outline.md §6 (2), §3.7): Vite builds the renderer only, as ESM, into
// renderer/dist/, which the scheme kermach-app://app/renderer/ already serves. Not the product build: a spike branch.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('.'),
  // Relative addresses: the pages load their chunks from the same folder of the scheme.
  base: './',
  build: {
    outDir: here('../dist'),
    emptyOutDir: true,
    target: 'es2023',
    // Chromium has modulepreload; the polyfill would fetch() the chunks, and connect-src is 'none'.
    modulePreload: { polyfill: false },
    sourcemap: false,
    minify: false,
    rollupOptions: {
      input: { project: here('project.html'), projects: here('projects.html') },
    },
  },
});
