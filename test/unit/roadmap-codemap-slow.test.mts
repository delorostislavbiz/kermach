// One file has a limit of time in the code map (plugins/roadmap/codemap/limit.js): all projects share one map process, and a
// strange file must not hold it for minutes. Such a file is left out, an answer of `kermach code` names it, and it is not tried
// again until it changes. The limit here is one second, so that the test does not wait for the real one.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { asked } from '../kermach-code.ts';
import { mapHost } from '../map-host.ts';
import { removeFolder } from '../remove-folder.ts';

process.env['KERMACH_CODEMAP_FILE_MS'] = '1000';
const require = createRequire(import.meta.url);
const CODEMAP = path.join(import.meta.dirname, '..', '..', 'plugins', 'roadmap', 'codemap');
const cm = require(path.join(CODEMAP, 'index.js'));
const { limited, Slow, tick } = require(path.join(CODEMAP, 'limit.js'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-slow-'));
// Windows may hold the folder for a moment after the process of the map has ended.
afterAll(() => removeFolder(work));
const mapFile = (root: string) => path.join(root, '.kermach', 'codemap', 'map.jsonl');
const put = (root: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const names = (map: any): string[] => map.files.map((f: any) => f.file).sort();

/** The parser takes minutes for it. */
const BRACKETS = '('.repeat(300_000);
/** The parser is quick, our own reading of the macros is not. */
const MACROS = `fn deep() { ${'a!('.repeat(1300)}g(1)${')'.repeat(1300)}; }`;

describe('a file that takes too long', { timeout: 120000 }, () => {
  let root = '';
  beforeAll(async () => {
    root = path.join(work, 'built');
    put(root, 'src/a.js', 'function target() {}\nfunction use() {\n  target();\n}\n');
    put(root, 'src/brackets.js', BRACKETS);
    put(root, 'src/macros.rs', MACROS);
    put(root, 'src/z.js', 'function last() {\n  target();\n}\n');
    put(root, 'src/z.rs', 'fn last_one() { g(1); }\n');
    fs.mkdirSync(path.dirname(mapFile(root)), { recursive: true });
    await cm.writeMap(mapFile(root), await cm.build(root));
  }, 120000);

  it('is left out, by the parser and by our own code; the files after it are read as ever', () => {
    const map = cm.readMap(mapFile(root));
    expect(names(map)).toEqual(['src/a.js', 'src/z.js', 'src/z.rs']);
    expect(map.head.skipped.slow.sort()).toEqual(['src/brackets.js', 'src/macros.rs']);
    expect(map.head.skipped.failed).toEqual([]);
    expect(Object.keys(map.head.slowAt).sort()).toEqual(['src/brackets.js', 'src/macros.rs']);
    const last = map.files.find((f: any) => f.file === 'src/z.js');
    expect(last.symbols.map((s: any) => s.name)).toEqual(['last']);
  });

  it('is named by the answers, found or not, and only where it was asked', () => {
    const line = 'код не в карте, файл разбирается слишком долго (ищите там grep): src/brackets.js, src/macros.rs';
    for (const args of [['callers', 'target'], ['find', 'absent'], ['find', 'last', '--in', 'src'], ['skip']])
      expect(asked(root, args).out.split('\n'), args.join(' ')).toContain(line);
    put(root, 'docs/x.js', '');
    expect(asked(root, ['find', 'last', '--in', 'docs']).out).not.toContain('слишком долго');
    expect(asked(root, ['skip']).out).toMatch(/разбираются слишком долго — файлов 2/);
  });

  it('only the time of the file itself counts: outside of a file there is no limit', () => {
    const spin = () => {
      for (let i = 0; i < 1e9; i++) tick();
    };
    expect(() => limited(spin)).toThrow(Slow);
    expect(() => {
      for (let i = 0; i < 1000; i++) tick();
    }).not.toThrow();
  });
});

describe('the map process', { timeout: 120000 }, () => {
  it('does not try the file again until it changes, and takes it when it is ordinary', async () => {
    process.env['T840_PERIOD_MS'] = '50';
    process.env['T840_PERIOD_X'] = '1';
    const host = mapHost();
    const root = path.join(work, 'live');
    fs.mkdirSync(path.join(root, '.kermach'), { recursive: true });
    put(root, 'a.js', 'function a() {}\n');
    put(root, 'slow.js', BRACKETS);
    const until = async (what: string, ok: (map: any) => boolean) => {
      const end = Date.now() + 60000;
      for (;;) {
        const map = cm.readMap(mapFile(root));
        if (map && ok(map)) return map;
        if (Date.now() > end) throw new Error(`no ${what}: ${JSON.stringify(map?.head)}`);
        await new Promise((res) => setTimeout(res, 100));
      }
    };
    const off = host.watch(root, mapFile(root), () => {});
    try {
      const first = await until('map', () => true);
      expect(first.head.skipped.slow).toEqual(['slow.js']);
      // Another file is taken at once: were the slow one tried in every look, each look would take a second and more.
      put(root, 'b.js', 'function b() {}\n');
      const second = await until('b.js', (m) => names(m).includes('b.js'));
      expect([second.head.skipped.slow, second.head.slowAt]).toEqual([['slow.js'], first.head.slowAt]);
      put(root, 'slow.js', 'function quick() {}\n');
      const third = await until('slow.js', (m) => names(m).includes('slow.js'));
      expect([third.head.skipped.slow, third.head.slowAt]).toEqual([[], {}]);
    } finally {
      off();
      await host.stop();
    }
  });
});
