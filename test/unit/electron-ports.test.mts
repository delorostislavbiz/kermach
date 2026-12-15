// Migration 04 part B, item 14: the six application modules that took Electron in place (settings, projects, notify,
// attention, tasks-badge, sound) take it through a port each, and the live port is a file of main/adapters/electron/.
// Each module is loaded here from its build with that file replaced by a fake port, and its neighbours by small fakes,
// as test/unit/stop-fallback.test.mts does for stop-all. The replacement stays on for the whole test: the modules load
// their port at the first use, not at their own load.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { ruT } from './ru-texts.mts';

const load = Module.createRequire(import.meta.url);
const original = (Module as any)._load;
const ENV_KEYS = ['KERMACH_SOUND', 'KERMACH_TOAST', 'KERMACH_DATA', 'TERMINALUS_SOUND', 'TERMINALUS_TOAST'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

/** A module of main's build, loaded fresh, whose requires named in stubs get the stub. */
function fresh(rel: string, stubs: Record<string, unknown>): any {
  const file = load.resolve(`../../dist/main/${rel}`);
  (Module as any)._load = function (req: string, parent: any, isMain: boolean) {
    if (parent && parent.filename === file && req in stubs) return stubs[req];
    return original.call(this, req, parent, isMain);
  };
  delete load.cache[file];
  return load(file);
}

afterEach(() => {
  (Module as any)._load = original;
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

const i18n = { t: ruT };

/** A window with a taskbar button that records what the signals do to it. */
const fakeWin = (o: { visible?: boolean; focused?: boolean; title?: string } = {}) => {
  const did: unknown[][] = [];
  return {
    did,
    isDestroyed: () => false,
    isVisible: () => o.visible !== false,
    isMinimized: () => false,
    isFocused: () => !!o.focused,
    getParentWindow: () => null,
    getTitle: () => o.title || 'Проекты',
    flashFrame: (on: boolean) => did.push(['flash', on]),
    setOverlayIcon: (icon: unknown, text: string) => did.push(['overlay', icon, text]),
  };
};

/** A fake taskbar port: windows given by the test, the focus handlers kept, each picture a record of its bitmap. */
const fakeTaskbar = (wins: unknown[]) => {
  const focus: (() => void)[] = [];
  const icons: { width: number; height: number; bytes: number }[] = [];
  const dock: string[] = [];
  return {
    focus,
    icons,
    dock,
    port: {
      windows: () => wins,
      onFocus: (fn: () => void) => focus.push(fn),
      icon: (bgra: Buffer, width: number, height: number) => {
        const icon = { width, height, bytes: bgra.length };
        icons.push(icon);
        return icon;
      },
      dockBadge: (text: string) => dock.push(text),
    },
  };
};

describe('sound.ts takes the beep through its Beeper port', () => {
  const loadSound = (beeps: string[], raised: string[]) =>
    fresh('sound.js', {
      './adapters/electron/signals.js': { beeper: { beep: () => beeps.push('beep') } },
      './projects.js': { projectId: (p: string) => p },
      './project-window.js': { projectOf: () => null, windowFor: () => null },
      './attention.js': { raise: (_p: string, what: string) => raised.push(what) },
      './settings.js': { get: () => ({ sound: true, notify: true }) },
      './notify.js': { forget: () => {}, show: () => {} },
      './tab-look.js': { shownTitle: () => 'вкладка' },
    });
  /** A daemon client whose list holds one terminal with no project window. */
  const fakeClient = () => {
    const on: Record<string, (m: unknown) => void> = {};
    return {
      on,
      client: {
        on: (ev: string, fn: (m: unknown) => void) => (on[ev] = fn),
        request: async () => ({ sessions: [{ sid: 's1', project: '' }] }),
      },
    };
  };

  it('a finish said by the agent (hook) raises the taskbar signal and beeps through the port', async () => {
    process.env.KERMACH_SOUND = '1';
    const beeps: string[] = [];
    const raised: string[] = [];
    const lines: string[] = [];
    const sound = loadSound(beeps, raised);
    const c = fakeClient();
    sound.attach(c.client, { log: (m: string) => lines.push(m) });
    c.on.state!({ sid: 's1', state: 'done', by: 'hook' });
    await new Promise((r) => setTimeout(r, 0));
    expect(raised).toEqual(['s1 закончил (hook)']);
    expect(beeps).toEqual(['beep']);
    expect(lines).toContain('звук: s1 закончил (hook) — играю');
  });

  it('a guess from the title neither raises nor beeps, and the test sound beeps through the port', async () => {
    process.env.KERMACH_SOUND = '1';
    const beeps: string[] = [];
    const raised: string[] = [];
    const sound = loadSound(beeps, raised);
    const c = fakeClient();
    sound.attach(c.client, { log: () => {} });
    c.on.state!({ sid: 's1', state: 'done', by: 'title' });
    await new Promise((r) => setTimeout(r, 0));
    expect([beeps, raised]).toEqual([[], []]);
    sound.test();
    expect(beeps).toEqual(['beep']);
  });
});

describe('attention.ts flashes and marks through its Taskbar port', () => {
  const loadAttention = (bar: ReturnType<typeof fakeTaskbar>, refreshed: string[]) =>
    fresh('attention.js', {
      './adapters/electron/signals.js': { taskbar: bar.port },
      './projects.js': { projectId: (p: string) => p },
      './project-window.js': { windowFor: () => null },
      './projects-window.js': { current: () => null },
      './i18n.js': i18n,
      './tasks-badge.js': { refresh: () => refreshed.push('refresh') },
    });

  it('an agent waiting flashes the visible window and puts the port-made dot on it; its focus takes both off', () => {
    const w = fakeWin();
    const bar = fakeTaskbar([w]);
    const refreshed: string[] = [];
    const lines: string[] = [];
    const attention = loadAttention(bar, refreshed);
    attention.raise('', 's1 ждёт ответа (hook)', (m: string) => lines.push(m));
    expect(bar.icons).toEqual([{ width: 16, height: 16, bytes: 16 * 16 * 4 }]);
    expect(w.did).toEqual([
      ['flash', true],
      ['overlay', bar.icons[0], 'Агент ждёт ответа'],
    ]);
    expect(attention.isMarked(w)).toBe(true);
    expect(bar.focus).toHaveLength(1);
    bar.focus[0]!();
    expect(w.did.slice(2)).toEqual([
      ['flash', false],
      ['overlay', null, ''],
    ]);
    expect(attention.hasMarks()).toBe(false);
    expect(refreshed).toEqual(['refresh']);
    expect(lines.at(-1)).toBe('внимание: снято — окно в фокусе (окон 1)');
  });

  it('with no visible window, or the window in view and focused, there is no signal', () => {
    const lines: string[] = [];
    const hidden = fakeWin({ visible: false });
    const attention = loadAttention(fakeTaskbar([hidden]), []);
    attention.raise('', 'x', (m: string) => lines.push(m));
    expect(hidden.did).toEqual([]);
    const seen = fakeWin({ focused: true });
    const again = loadAttention(fakeTaskbar([seen]), []);
    again.raise('', 'y', (m: string) => lines.push(m));
    expect(seen.did).toEqual([]);
    expect(lines).toEqual([
      'внимание: x — видимых окон нет, сигнала нет',
      'внимание: y — окно «Проекты» на виду, сигнала нет',
    ]);
  });
});

describe('tasks-badge.ts draws the count through the Taskbar port', () => {
  const TASKS = Symbol.for('kermach.tasks');
  afterEach(() => {
    delete (globalThis as any)[TASKS];
  });

  it("today's tasks put a 32x32 port-made badge on each window that has no agent mark, and none removes it", () => {
    const marked = fakeWin({ title: 'marked' });
    const plain = fakeWin();
    const bar = fakeTaskbar([plain, marked]);
    const badge = fresh('tasks-badge.js', {
      './adapters/electron/signals.js': { taskbar: bar.port },
      './attention.js': { hasMarks: () => true, isMarked: (w: unknown) => w === marked },
      './i18n.js': i18n,
    });
    let n = 3;
    (globalThis as any)[TASKS] = { badgeOn: () => true, summary: () => ({ n }) };
    const lines: string[] = [];
    badge.tick((m: string) => lines.push(m), true);
    expect(bar.icons).toEqual([{ width: 32, height: 32, bytes: 32 * 32 * 4 }]);
    expect(plain.did).toEqual([['overlay', bar.icons[0], 'Дел на сегодня: 3']]);
    expect(marked.did).toEqual([]);
    n = 0;
    badge.tick((m: string) => lines.push(m), true);
    expect(plain.did.at(-1)).toEqual(['overlay', null, '']);
    expect(lines).toEqual(['значок: дел на сегодня 3', 'значок: дел на сегодня 0']);
  });
});

describe('notify.ts shows notifications through its Toasts port', () => {
  /** A fake Notification: what was made, shown and closed, and its handlers. */
  const fakeToasts = (supported = true) => {
    const made: { o: unknown; on: Record<string, (...a: unknown[]) => void>; shown: number; closed: number }[] = [];
    return {
      made,
      port: {
        appName: () => 'Kermach',
        packaged: () => false,
        setActivator: () => {},
        supported: () => supported,
        create: (o: unknown) => {
          const t = { o, on: {} as Record<string, (...a: unknown[]) => void>, shown: 0, closed: 0 };
          made.push(t);
          return {
            on: (ev: string, fn: (...a: unknown[]) => void) => (t.on[ev] = fn),
            show: () => t.shown++,
            close: () => t.closed++,
          };
        },
      },
    };
  };
  const loadNotify = (toasts: ReturnType<typeof fakeToasts>) => {
    process.env.KERMACH_TOAST = '1';
    return fresh('notify.js', {
      './adapters/electron/signals.js': { toasts: toasts.port },
      '../../daemon/protocol.js': { CHANNEL: 'stable' },
      './i18n.js': i18n,
    });
  };

  it('a reminder makes a silent notification by the port, shows it, and a click runs its action', () => {
    const toasts = fakeToasts();
    const notify = loadNotify(toasts);
    const clicks: string[] = [];
    const lines: string[] = [];
    const o = { key: 'k1', title: 'Дело', body: 'сейчас', on: true, click: () => clicks.push('click') };
    expect(notify.remind(o, (m: string) => lines.push(m))).toBe('shown');
    expect(toasts.made).toHaveLength(1);
    expect(toasts.made[0]!.o).toEqual({ title: 'Дело', body: 'сейчас', silent: true });
    expect(toasts.made[0]!.shown).toBe(1);
    // The same key again replaces the notification: the old one is closed. A click on the new one runs the action.
    notify.remind(o, (m: string) => lines.push(m));
    expect(toasts.made[0]!.closed).toBe(1);
    expect(toasts.made).toHaveLength(2);
    toasts.made[1]!.on.click!();
    expect(clicks).toEqual(['click']);
    expect(lines).toEqual(['уведомление: «Дело» | «сейчас» — показано', 'уведомление: «Дело» | «сейчас» — показано']);
  });

  it('a system without notifications (the port says so) makes none and writes why', () => {
    const toasts = fakeToasts(false);
    const notify = loadNotify(toasts);
    const lines: string[] = [];
    const r = notify.remind({ key: 'k', title: 'Т', body: 'Б', on: true, click: () => {} }, (m: string) =>
      lines.push(m),
    );
    expect(r).toBe('no');
    expect(toasts.made).toEqual([]);
    expect(lines).toEqual(['уведомление: «Т» | «Б» — система уведомлений не поддерживает']);
  });

  it('outside a built program register writes no key: the port says it is not packaged', () => {
    if (process.platform !== 'win32') return;
    const notify = loadNotify(fakeToasts());
    const lines: string[] = [];
    notify.register({ log: (m: string) => lines.push(m) });
    expect(lines).toEqual(['уведомления: запуск не из собранной программы — ключи в реестре не пишу']);
  });
});

describe("projects.ts shrinks Orca's picture through its Pictures port", () => {
  const PNG = 'data:image/png;base64,AAAA';
  const SMALL = 'data:image/png;base64,QUJD';
  /** A data folder with an Orca file holding one project with an uploaded picture. */
  const orcaDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-ports-'));
    const orcaFile = path.join(dir, 'orca-data.json');
    fs.writeFileSync(
      orcaFile,
      JSON.stringify({ repos: [{ id: 'r1', path: path.join(dir, 'proj'), repoIcon: { type: 'image', src: PNG } }] }),
    );
    return { dir, orcaFile };
  };
  const importWith = (pictures: unknown) => {
    const projects = fresh('projects.js', { './adapters/electron/projects.js': { pictures }, './i18n.js': i18n });
    const { dir, orcaFile } = orcaDir();
    try {
      const data = projects.load(dir);
      expect(projects.importFromOrca(dir, data, { orcaFile })).toEqual({ count: 1 });
      return data.projects[0];
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('a picture wider than 128 pixels is shrunk to 128 wide by the port', () => {
    const resized: unknown[] = [];
    const small = { getSize: () => ({ width: 128, height: 64 }), resize: () => small, toDataURL: () => SMALL };
    const big = {
      getSize: () => ({ width: 256, height: 128 }),
      resize: (o: unknown) => (resized.push(o), small),
      toDataURL: () => PNG,
    };
    const p = importWith({ fromDataURL: () => big });
    expect(resized).toEqual([{ width: 128, quality: 'best' }]);
    expect(p.image).toBe(SMALL);
  });

  it('when the port cannot read the picture (no Electron), the picture is taken as is', () => {
    const p = importWith({
      fromDataURL: () => {
        throw new TypeError('no nativeImage');
      },
    });
    expect(p.image).toBe(PNG);
  });
});

describe('settings.ts takes the system language through its SettingsHost port', () => {
  const host = (locale: () => string, preferred: string[] = []) => ({
    getLocale: locale,
    preferredLanguages: () => preferred,
  });
  const loadSettings = (h: unknown) => fresh('settings.js', { './adapters/electron/settings.js': { host: h } });

  it("the label language is the host's locale, then its first preferred language; ru gives '', others en", () => {
    expect(loadSettings(host(() => 'uk-UA')).sysLang()).toBe('uk');
    expect(loadSettings(host(() => '', ['de-DE'])).sysLang()).toBe('de');
    expect(loadSettings(host(() => 'ru')).sysLang()).toBe('');
    expect(loadSettings(host(() => 'fr-FR')).sysLang()).toBe('en');
    // A host that throws (no Electron) gives en, as before.
    const broken = host(() => {
      throw new TypeError('no app');
    });
    expect(loadSettings(broken).sysLang()).toBe('en');
  });
});
