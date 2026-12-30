// What every new page has around its screen (docs/renderer-design.md §2.3, steps 3–7): the look, the language, the own
// icons and the settings, applied before the root is mounted and kept up to date after.
// - The legacy page asks settings:look and settings:dict again after every `settings:changed`; this one asks
//   settings:first with those two parts, one call per event, in the order of the events, so the last answer stays.
// - The settings and the own icons come with the payload of their events, as on the legacy page.
// - The document changes first, then the atom, so a subscriber already finds the new colours. An answer equal to the
//   one before changes nothing and tells nobody.
import { Effect, Stream } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Bridge } from '../adapter/bridge.ts';
import { call } from '../adapter/call.ts';
import { EventHub } from '../adapter/events.ts';
import { firstReadOf, type Page } from '../first-read.ts';
import { rememberPresses } from './give-back.ts';
import { installGlobals } from './globals.ts';
import { isMac } from './keys.ts';
import { langAtom, translator, type LangValue } from './i18n.ts';
import { acceptOwn, ownAtom } from './icons.ts';
import { lookAtom, lookWriter, type LookValue } from './look.ts';
import { moveOldKeys } from './moved.ts';
import { settingsAtom, settingsFailAtom, settingsReadAtom } from './settings.ts';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Runs the steps before the mount; what listens lives as long as the page's scope. Succeeds with the first read. */
export const startShell = (page: Page) =>
  Effect.gen(function* () {
    const bridge = yield* Bridge;
    const hub = yield* EventHub;
    const registry = yield* AtomRegistry.AtomRegistry;
    const root = document.documentElement;

    const writeLook = lookWriter(root);
    const setLook = (look: LookValue): void => {
      if (same(look, registry.get(lookAtom))) return;
      writeLook(look);
      registry.set(lookAtom, look);
    };
    const setLang = (lang: LangValue): void => {
      if (same(lang, registry.get(langAtom))) return;
      const tr = translator(lang);
      root.lang = tr.lang;
      // The title of the project window is the project's name (S6–S7).
      if (page === 'Projects') document.title = tr.t('projects.kermachProekty', 'Kermach — Projects');
      registry.set(langAtom, lang);
    };

    // Before the first read, so a change during it is not lost.
    const settingsChanged = yield* hub.events('settings:changed');
    const iconsChanged = yield* hub.events('tabIcons:changed');

    // Before the import of the preferences, which reads the new names.
    moveOldKeys();
    // macOS has its own window buttons, on the left; the style sheets hide ours and make room (t233).
    root.classList.toggle('mac', isMac());
    // Endless animations pause while the window is hidden (t654; the rule is in renderer/ui-kermach.css).
    const hidden = (): void => void root.classList.toggle('k-hidden', document.hidden);
    hidden();
    document.addEventListener('visibilitychange', hidden);
    rememberPresses(document);

    const first = yield* firstReadOf(page);
    // The writer runs once even without a look: data-ui and data-mode are always there.
    // What main/first-look.ts wrote goes first: the theme may have changed since.
    root.removeAttribute('style');
    writeLook(null);
    setLook(first?.look ?? null);
    setLang(first?.dict ?? null);
    registry.set(ownAtom, acceptOwn(first?.tabIcons));
    installGlobals(registry);

    yield* settingsChanged.pipe(
      Stream.runForEach((settings) =>
        Effect.gen(function* () {
          registry.set(settingsAtom, settings);
          const next = yield* call(bridge, 'settings:first', [{ parts: ['look', 'dict'] }]);
          setLook(next.look ?? null);
          setLang(next.dict ?? null);
          // A refused or failed call leaves the page as it is; the next change asks again.
        }).pipe(Effect.ignore),
      ),
      Effect.forkScoped,
    );
    yield* iconsChanged.pipe(
      Stream.runForEach((list) =>
        Effect.sync(() => {
          registry.set(ownAtom, acceptOwn(list));
          window.dispatchEvent(new Event('kermach-icons'));
        }),
      ),
      Effect.forkScoped,
    );
    // The settings are not needed for the first frame. A change that came meanwhile is newer than this answer.
    yield* call(bridge, 'settings:get', undefined).pipe(
      Effect.tap((settings) =>
        Effect.sync(() => {
          if (registry.get(settingsAtom) === null) registry.set(settingsAtom, settings);
        }),
      ),
      Effect.tapError((e) =>
        Effect.sync(() => registry.set(settingsFailAtom, e._tag === 'IpcError' ? e.message : `${e._tag} ${e.channel}`)),
      ),
      Effect.ignore,
      Effect.ensuring(Effect.sync(() => registry.set(settingsReadAtom, true))),
      Effect.forkScoped,
    );
    return first;
  });
