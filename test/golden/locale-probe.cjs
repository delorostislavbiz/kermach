// Prints the UI language Electron sees. The ported window checks look for Russian window titles (the Russian title of the Projects window),
// and the app takes its language from the system, so CI must run them with a Russian UI language.
// Usage: electron test/golden/locale-probe.cjs   (exit 0 when the app language would be Russian)
'use strict';
const { app, dialog } = require('electron');
dialog.showErrorBox = () => {};
process.on('uncaughtException', () => app.exit(2));
app.whenReady().then(() => {
  const locale = app.getLocale();
  const preferred = app.getPreferredSystemLanguages();
  process.stdout.write(`getLocale: ${locale}; preferred: ${preferred.join(', ')}\n`);
  app.exit(/^ru\b/i.test(locale || preferred[0] || '') ? 0 : 1);
});
