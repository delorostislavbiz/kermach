// The icons of the new pages against renderer/icons.js (docs/renderer-inventory.md S4; t1659, t2117): the same drawings,
// palette and captions, the same text of an icon, the same answer of cleanSvg, and the same drawing once it is a view.
import { describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Locator, TestHost } from 'effect/ui/testing';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import * as I from '../../renderer/next/src/shared/icons.ts';
import { legacyIcons } from '../../renderer/next/src/shared/globals.ts';
import { nodesOf, type SvgNode } from '../../renderer/next/src/shared/svg.ts';
import { STATES } from '../../renderer/next/src/shared/states.ts';
import { langOf, legacyPage, plain } from './legacy-page.mts';
import { digest, LEGACY_SIDE, recorded } from './legacy-record.mts';

const OWN_LIST = [
  { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 10 10', body: '<circle cx="5" cy="5" r="4" fill="#123456"/>' },
  {
    id: 'my-0bac85e62bae',
    name: 'two <b>',
    vb: '0 0 24 24',
    body: '<g fill="none"><path d="M1 1h2" stroke="red"/><rect x="1" y="2" width="3" height="4" fill="#00ff00"/></g>',
  },
  { id: 'my-bad', name: 'bad id', vb: '0 0 1 1', body: '<path d="M0 0"/>' },
  { id: 'my-0bac85e62baf', name: 'no shape', vb: '0 0 1 1', body: '<script>x</script>' },
  null,
];
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('renderer/next: the icons', () => {
  it('S4: the data is the one of icons.js', () => {
    const old = legacyPage().Icons;
    for (const k of ['ICONS', 'SVC', 'PALETTE', 'BUILTIN', 'DEFAULT_COLOR', 'MAX_OWN', 'MAX_OWN_FILE'] as const) {
      expect(I[k], k).toEqual(plain(old[k]));
      expect(Object.keys(Object(I[k])), k).toEqual(Object.keys(Object(old[k])));
    }
  });
  it('S4: the captions are the same in every language, and the English of the code is en.json', () => {
    const old = legacyPage();
    for (const lang of ['en', 'uk', 'de', 'ru']) {
      const value = langOf(lang);
      old.set({ dict: value });
      const was = plain(old.Icons.TITLES);
      expect(Object.keys(I.TITLES)).toEqual(Object.keys(was));
      for (const name of Object.keys(was)) expect(I.titleOf(translator(value), {}, name), name).toBe(was[name]);
    }
    for (const t of Object.values(I.TITLES)) expect(t.en, t.key).toBe(langOf('en').dict[t.key]);
  });
  it('S4: the own icons: the same ids are accepted, the same names and markup; the grid ends with them', () => {
    const old = legacyPage().Icons;
    const ids = plain(old.setOwn(OWN_LIST));
    const own = I.acceptOwn(OWN_LIST);
    expect(Object.keys(own)).toEqual(ids);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(I.ownOf(own, id)).toEqual(plain(old.ownOf(id)));
    expect(I.gridOf(own)).toEqual(plain(old.GRID));
    expect(I.titleOf(translator(null), own, ids[0])).toBe('dot');
    for (const bad of [null, undefined, 'x', {}, [1, 'a']]) expect(I.acceptOwn(bad)).toEqual({});
  });
  it('S4: the text of an icon is the same', () => {
    const old = legacyPage().Icons;
    old.setOwn(OWN_LIST);
    const own = I.acceptOwn(OWN_LIST);
    for (const name of [...Object.keys(I.ICONS), ...Object.keys(own), 'toString', 'no-such'])
      for (const [color, size, width] of [
        ['#FF8C00', 18, 1.75],
        ['red', 24, 2.2],
        [undefined, undefined, undefined],
      ] as const)
        expect(I.iconText(own, name, { color, size, width }), name).toBe(old.svg(name, color, size, width));
  });
  /** The files a person may choose, the hostile ones too. */
  const svgFiles = (): unknown[] => {
    const svg = (body: string, root = 'viewBox="0 0 24 24"') => `<svg ${root}>${body}</svg>`;
    return [
      svg('<path d="M1 1h2"/>'),
      svg('<path d="M1 1h2"/>', 'width="10" height="20" fill="none" stroke="currentColor" stroke-width="2"'),
      svg('<path d="M1 1h2"/>', 'viewBox="0,0,0,24"'),
      `<?xml version="1.0"?><!DOCTYPE svg><!-- c -->${svg("<circle cx='1' cy=2 r='3' style='fill:#fff; stroke: url(#a)'/>")}`,
      svg('<script>alert(1)</script><path d="M1 1" onclick="x()"/>'),
      svg('<foreignObject><div><path d="M0 0"/></div></foreignObject><rect width="1" height="1"/>'),
      svg('<image href="http://x/y.png"/>'),
      svg('<g transform="rotate(45)"><g><line x1="0" y1="0" x2="1" y2="1"/></g></g></g></g>'),
      svg(
        '<svg x="1"><path d="M1 1"><title>t</title></path></svg><polygon points="0,0 1,1" fill="red" stroke="blue"/>',
      ),
      svg('<path d="M1 1" fill="red&quot;"/><path d="javascript:1"/>'),
      svg('<path d="M1 1"/>').slice(0, -6),
      '<path d="M1 1"/>',
      '<svg/>',
      'text',
      '',
      42,
      svg(`<path d="${'M1 1'.repeat(3000)}"/>`),
      'x'.repeat(I.MAX_OWN_FILE + 1),
    ];
  };
  it('S4: cleanSvg gives the same answer, the hostile files too', () => {
    const old = legacyPage().Icons;
    for (const f of svgFiles()) expect(I.cleanSvg(f), String(f).slice(0, 80)).toEqual(plain(old.cleanSvg(f)));
  });
  const pictures = [PNG, 'data:image/svg+xml;base64,AAAA', 'http://x/a.png', `${PNG}"`, 1, null, undefined];
  pictures.push(PNG + 'A'.repeat(3e5));
  it('S4: a picture: only a raster data: URL of a sensible size', () => {
    const old = legacyPage().Icons;
    for (const s of pictures) expect(I.isImage(s)).toBe(old.isImage(s));
    expect(pictures.map((s) => I.isImage(s))).toEqual([true, false, false, false, false, false, false, false]);
  });

  // The record: every drawing by its digest, and whole what cleanSvg makes of a foreign file.
  const record = recorded('icons');
  /** The answers of one side; `s` is the legacy window.Icons or the new module under its names. */
  const answers = (s: any) => {
    const ids = s.setOwn(OWN_LIST);
    const drawn = (all: object) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, digest(v)]));
    const texts = (color?: string, size?: number, width?: number) =>
      [...Object.keys(s.ICONS), ...ids].map((name) => s.svg(name, color, size, width));
    return {
      limits: [s.MAX_OWN, s.MAX_OWN_FILE, s.DEFAULT_COLOR],
      palette: s.PALETTE,
      grid: s.GRID,
      drawings: drawn(s.ICONS),
      services: drawn(s.SVC),
      own: ids.map((id: string) => [id, s.ownOf(id)]),
      'cpu and no icon': [s.svg('cpu', '#FF8C00', 18, 1.75), s.svg('cpu', 'red', 24, 2.2), s.svg('no-such', 'red', 9)],
      'every icon': [digest(texts()), digest(texts('#FF8C00', 18, 1.75)), digest(texts('red', 24, 2.2))],
      cleanSvg: svgFiles().map((f) => {
        const got = s.cleanSvg(f);
        return JSON.stringify(got).length > 1000 ? digest(got) : got;
      }),
    };
  };
  it(`${LEGACY_SIDE}: the recorded icons are those of renderer/icons.js`, () => {
    record.legacy(answers(legacyPage().Icons));
  });
  it('S4: the recorded drawings, palette, grid, own icons, and what is left of a foreign file', () => {
    record.sameAll(answers(legacyIcons(AtomRegistry.make())));
  });
});

/** A canvas and a picture that write down what is drawn: the tile is the list of the calls. */
const drawing = () => {
  const calls: unknown[] = [];
  class Picture {
    src = '';
    naturalWidth = 300;
    naturalHeight = 150;
    decode() {
      calls.push(['decode', this.src.slice(0, 40)]);
      return this.src.includes('broken') ? Promise.reject(new Error('broken')) : Promise.resolve();
    }
  }
  const g = new Proxy({} as Record<string, unknown>, {
    get:
      (_, k) =>
      (...args: unknown[]) =>
        calls.push([k, ...args.map((a) => (a instanceof Picture ? a.src : a))]),
    set: (_, k, v) => (calls.push([`${String(k)}=`, v]), true),
  });
  const canvas = {
    set width(v: number) {
      calls.push(['width=', v]);
    },
    set height(v: number) {
      calls.push(['height=', v]);
    },
    getContext: (kind: string) => (calls.push(['getContext', kind]), g),
    toDataURL: (type: string) => (calls.push(['toDataURL', type]), `data:${type};drawn`),
  };
  const document = { createElement: (tag: string) => (calls.push(['createElement', tag]), canvas) };
  return { calls, document, Image: Picture };
};

describe('renderer/next: the tile of the window (S4, tilePNG)', () => {
  const TILES: readonly (readonly [string, string, number?, string?])[] = [
    ['cpu', '#2091F6'],
    ['folder', 'red', 64],
    ['my-0bac85e62bad', '#123456', 32],
    ['my-0bac85e62bae', '#ECA855'],
    ['no such icon', '#20A98C', 16],
    ['cpu', '#2091F6', 256, PNG],
    ['cpu', '#2091F6', 48, `${PNG}broken`],
    ['cpu', '#2091F6', 256, 'http://x/a.png'],
  ];
  it('S4: the same calls on the canvas as icons.js, for an icon, an own one, a picture and a broken picture', async () => {
    const old = legacyPage();
    old.Icons.setOwn(OWN_LIST);
    const own = I.acceptOwn(OWN_LIST);
    for (const [name, color, size, image] of TILES) {
      const was = drawing();
      Object.assign(old.globals, { document: was.document, Image: was.Image });
      const before = await old.Icons.tilePNG(name, color, size, image);
      const now = drawing();
      vi.stubGlobal('document', now.document);
      vi.stubGlobal('Image', now.Image);
      try {
        expect(await I.tilePNG(own, name, color, size, image)).toBe(before);
      } finally {
        vi.unstubAllGlobals();
      }
      expect(now.calls, `${name} ${color} ${size} ${image}`).toEqual(plain(was.calls));
      expect(now.calls.length).toBeGreaterThan(5);
    }
  });
});

describe('renderer/next: the tile of the window against its record (S4)', () => {
  const record = recorded('icon-tiles');
  const TILES: readonly (readonly [string, string, number?, string?])[] = [
    ['cpu', '#2091F6'],
    ['my-0bac85e62bad', '#123456', 32],
    ['no such icon', '#20A98C', 16],
    ['cpu', '#2091F6', 256, PNG],
    ['cpu', '#2091F6', 48, `${PNG}broken`],
  ];
  const nameOf = (tile: (typeof TILES)[number]) => tile.filter(Boolean).join(' ').replace(PNG, 'picture ');
  it(`${LEGACY_SIDE}: the recorded calls on the canvas are those of its tilePNG`, async () => {
    const old = legacyPage();
    old.Icons.setOwn(OWN_LIST);
    const all: Record<string, unknown> = {};
    for (const tile of TILES) {
      const was = drawing();
      Object.assign(old.globals, { document: was.document, Image: was.Image });
      const answer = await old.Icons.tilePNG(...tile);
      all[nameOf(tile)] = { answer, calls: was.calls };
    }
    record.legacy(all);
  });
  it('S4: the recorded calls on the canvas, for an icon, an own one, a picture and a broken picture', async () => {
    const all: Record<string, unknown> = {};
    for (const tile of TILES) {
      const now = drawing();
      vi.stubGlobal('document', now.document);
      vi.stubGlobal('Image', now.Image);
      try {
        const answer = await I.tilePNG(I.acceptOwn(OWN_LIST), ...tile);
        all[nameOf(tile)] = { answer, calls: now.calls };
      } finally {
        vi.unstubAllGlobals();
      }
    }
    record.sameAll(all);
  });
});

describe('renderer/next: the icons as elements of a view', () => {
  const text = (n: SvgNode): string => {
    const attrs = Object.entries(n.attrs).map(([k, v]) => ` ${k}="${v}"`);
    const inside = n.children.map(text).join('');
    return `<${n.tag}${attrs.join('')}${inside ? `>${inside}</${n.tag}>` : '/>'}`;
  };
  it('every drawing reads back as it was written', () => {
    const all = [
      ...Object.values(I.ICONS),
      ...Object.values(I.SVC),
      ...Object.values(STATES).map((s) => s.svg),
      ...Object.values(I.acceptOwn(OWN_LIST)).map((o) => o.body),
    ];
    expect(all.length).toBeGreaterThan(90);
    for (const s of all) expect(nodesOf(s).map(text).join('')).toBe(s);
  });

  /** An element of the test host, or a node of a drawing, as plain data. */
  const shape = (n: any): unknown => ({ tag: n.tag, attrs: { ...n.attrs }, children: n.children.map(shape) });
  /** The picture of a project: what is drawn, and what after its image failed. */
  const steps = (props: { icon: string; image?: string; color?: string; size?: number }, own: I.Own = {}) =>
    Effect.gen(function* () {
      const registry = yield* AtomRegistry.AtomRegistry;
      registry.set(I.ownAtom, own);
      const root = yield* TestHost.mount(I.ProjectArt, props);
      yield* TestHost.settle;
      const count = () => ['img', 'svg'].map((t) => root.all(Locator.tag(t)).length);
      const before = count();
      const svg = root.query(Locator.tag('svg'));
      const drawn = svg ? shape(svg) : null;
      if (root.query(Locator.tag('img'))) {
        Locator.fire(root.get(Locator.tag('img')), 'error');
        yield* TestHost.settle;
      }
      return { before, drawn, after: count() };
    });
  const services = Layer.mergeAll(
    TestHost.layer(),
    Layer.sync(AtomRegistry.AtomRegistry, () => AtomRegistry.make()),
  );
  const art = (...a: Parameters<typeof steps>) =>
    Effect.runPromise(Effect.scoped(steps(...a)).pipe(Effect.provide(services)));
  it('S4: ProjectArt draws the icon, the own one too, as the text has it', async () => {
    const own = I.acceptOwn(OWN_LIST);
    for (const icon of ['cpu', 'my-0bac85e62bae']) {
      const { drawn } = await art({ icon, color: '#FF8C00', size: 24 }, own);
      const want = nodesOf(I.iconText(own, icon, { color: '#FF8C00', size: 24 }))[0] as SvgNode;
      const { xmlns: _xmlns, ...attrs } = want.attrs;
      expect(drawn).toEqual(shape({ ...want, attrs }));
    }
  });
  it('S4: ProjectArt shows the picture, and the icon when it cannot be read (t1659)', async () => {
    expect(await art({ icon: 'cpu', image: PNG })).toMatchObject({ before: [1, 0], after: [0, 1] });
    expect(await art({ icon: 'cpu', image: 'http://x/a.png' })).toMatchObject({ before: [0, 1] });
  });
});
