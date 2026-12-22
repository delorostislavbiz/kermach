// contract/plugin.ts (plugin interface v1, docs/main-design.md §8.6) held against the code it describes: the compiler
// checks that each key list covers its interface, and this test checks that the code has exactly those keys.
// - the ctx of a main part: a real instance made by main/plugin-bridge.js (callOutside, no Electron needed);
// - the host of a user plugin: renderer/plugin-worker.js run in a vm with a fake Worker global;
// - the Worker messages: the tags the Worker and the window (renderer/project-page.js loadOwn, renderer/next/src/plugins/own.ts) read and send;
// - plugin.json: the fields main/plugins.js and main/i18n.js read.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import {
  MAIN_CTX_KEYS,
  PLUGIN_JSON_KEYS,
  PLUGIN_TO_WORKER,
  USER_HOST_KEYS,
  WINDOW_TO_WORKER,
  WORKER_TO_PLUGIN,
  WORKER_TO_WINDOW,
} from '../../contract/plugin.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();
const tags = (text: string, re: RegExp) => sorted([...text.matchAll(re)].map((m) => String(m[1] ?? m[2])));

describe('contract/plugin.ts against the code (docs/main-design.md §8.6)', () => {
  it('MainCtx: the keys of a real main-part ctx', async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-plugin-contract-'));
    try {
      const dir = path.join(data, 'plugins', 'probe');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'plugin.json'), '{ "name": "Probe", "main": "main.js" }');
      fs.writeFileSync(path.join(dir, 'window.js'), '');
      fs.writeFileSync(
        path.join(dir, 'main.js'),
        'module.exports = (ctx) => ({ handle: () => ({ ctx: Object.keys(ctx), project: Object.keys(ctx.project), settings: Object.keys(ctx.settings) }), stop() {} });',
      );
      fs.writeFileSync(
        path.join(data, 'settings.json'),
        JSON.stringify({ lang: 'ru', plugins: { probe: true }, pluginMain: { probe: true } }),
      );
      // The build: main's sources require TypeScript siblings that only the build resolves (Migration 04 S8).
      require('../../dist/main/settings.js').load(data);
      const bridge = require('../../dist/main/plugin-bridge.js');
      const log: string[] = [];
      const keys = await bridge.callOutside(
        'probe',
        'keys',
        [],
        { send: () => {}, terminals: async () => ({ tabs: [], waiting: [] }) },
        { dataDir: data, log: (m: string) => log.push(m) },
      );
      expect(log.some((l) => l.startsWith('плагин probe: главная часть подключена'))).toBe(true);
      expect(sorted(keys.ctx)).toEqual(sorted(MAIN_CTX_KEYS));
      expect(sorted(keys.project)).toEqual(['id', 'name', 'path']);
      expect(sorted(keys.settings)).toEqual(['get', 'set']);
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });

  it('UserHost: the keys of the host the Worker gives a user plugin', () => {
    let hostKeys: string[] = [];
    const posted: string[] = [];
    const listeners: Array<(ev: unknown) => void> = [];
    const self: Record<string, unknown> = {
      postMessage: (m: { t: string }) => posted.push(m.t),
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        if (type === 'message') listeners.push(cb);
      },
      // The plugin code: what importScripts of the plugin's url runs.
      importScripts: () =>
        (self.kermachPlugin as (f: (h: object) => void) => void)((h) => {
          hostKeys = Object.keys(h);
        }),
    };
    self.self = self;
    const context = vm.createContext(self);
    vm.runInContext(read('renderer/plugin-worker.js'), context);
    const send = (data: object) => {
      for (const cb of listeners) cb({ isTrusted: true, data });
    };
    send({ t: 'load', url: 'plugin.js', project: { id: 'p', name: 'P', path: 'C:\\p', color: '', icon: '' } });
    send({ t: 'start' });
    expect(sorted(hostKeys)).toEqual(sorted(USER_HOST_KEYS));
    expect(posted).toEqual(['ready', 'started']);
  });

  it('WindowToWorker and WorkerToWindow: the tags the Worker and the window read and send', () => {
    const worker = read('renderer/plugin-worker.js');
    const page = read('renderer/project-page.js');
    const from = page.indexOf('const loadOwn = ');
    const to = page.indexOf('w.kermachPlugin = ', from);
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const loadOwn = page.slice(from, to);
    // The window to the Worker: what the Worker reads, and what the window sends.
    expect(tags(worker, /d\.t === '(\w+)'/g)).toEqual(sorted(WINDOW_TO_WORKER));
    expect(tags(loadOwn, /send\(\{ t: '(\w+)'/g)).toEqual(sorted(WINDOW_TO_WORKER));
    // The new project page sends and reads the same.
    const own = read('renderer/next/src/plugins/own.ts');
    expect(tags(own, /send\(\{ t: '(\w+)'/g)).toEqual(sorted(WINDOW_TO_WORKER));
    expect(tags(own, /d\['t'\] === '(\w+)'|case '(\w+)':/g)).toEqual(sorted(WORKER_TO_WINDOW));
    // The Worker to the window: what the Worker posts, and what the window reads.
    expect(tags(worker, /post\(\{ t: '(\w+)'/g)).toEqual(sorted(WORKER_TO_WINDOW));
    expect(tags(loadOwn, /d\.t === '(\w+)'/g)).toEqual(sorted(WORKER_TO_WINDOW));
  });

  it('the old names of the Worker messages stay, as aliases (docs/answers-04-s10.md §2, item 11)', () => {
    expect(WORKER_TO_PLUGIN).toBe(WINDOW_TO_WORKER);
    expect(PLUGIN_TO_WORKER).toBe(WORKER_TO_WINDOW);
  });

  it('PluginJson: the fields main reads from plugin.json', () => {
    const plugins = read('main/plugins.ts');
    const fields = tags(plugins.slice(plugins.indexOf('function full(')), /\bj\.(\w+)/g);
    // lang is read by main/i18n.ts langs(conf), which plugins.ts calls with the whole object.
    expect(/conf && conf\.lang\b/.test(read('main/i18n.ts'))).toBe(true);
    expect(sorted([...fields, 'lang'])).toEqual(sorted(PLUGIN_JSON_KEYS));
  });
});
