// The build of the pages on which test/smoke/dialogs-next.cjs tries the menu and the dialogs, and settings-next.cjs the
// window "Settings" beside the legacy one, in a hidden window. The settings are those of the pages (vite.config.ts); only
// the pages and the folder differ. Never staged: run-pages.cjs
// builds it into the folder of its run (KERMACH_PROBE_OUT) and removes it.
import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite-plus';
import pages from './vite.config.ts';

const out = process.env.KERMACH_PROBE_OUT;
if (!out) throw new Error('KERMACH_PROBE_OUT is not set: this page is built by test/smoke/run-pages.cjs');

const config = mergeConfig(pages, { build: { outDir: out } });
config.build.rollupOptions.input = {
  probe: fileURLToPath(new URL('./dialogs-probe.html', import.meta.url)),
  settings: fileURLToPath(new URL('./settings-probe.html', import.meta.url)),
  settingsLegacy: fileURLToPath(new URL('./settings-legacy-probe.html', import.meta.url)),
};
export default config;
