// The window "Settings" of 1.3.0 (renderer/dialogs.js) over the same made-up main as the new one, for
// test/smoke/settings-next.cjs. The scripts are the files of the program, one after another, as in projects.html.
import { fake, ready } from './settings-probe-main.ts';

const page = window as unknown as {
  kermach: unknown;
  Dialogs: { settings: (bridge: unknown) => Promise<unknown> };
};
page.kermach = fake.bridge;
const script = (name: string) =>
  new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = `../${name}`;
    el.addEventListener('load', resolve);
    el.addEventListener('error', reject);
    document.head.append(el);
  });
for (const name of ['theme.js', 'i18n.js', 'icons.js', 'states.js', 'agent-logos.js', 'keys.js', 'dialogs.js'])
  await script(name);
void page.Dialogs.settings(fake.bridge);
ready();
