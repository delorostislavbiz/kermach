// The icons of both windows (docs/renderer-inventory.md S4), ported from renderer/icons.js: the built-in drawings
// (icons-data.ts), the person's own ones (t2117), the picture of a project (t1659) and the tile of the taskbar.
// - A component draws with `iconView` and `ProjectArt`, and lists `OwnIcons` in `reads`.
// - The plugins get the same drawings as text (`iconText`), through window.Icons (globals.ts).
import { Schema } from 'effect';
import { Atom } from 'effect/reactivity';
import { UiAtom, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import type { Translator } from './i18n.ts';
import { BUILTIN, ICONS, TITLES, LUCIDE } from './icons-data.ts';
import { drawing } from './svg.ts';

export { BUILTIN, ICONS, PALETTE, SVC, TITLES } from './icons-data.ts';

/** Grey: a project or a terminal that was given no colour (the same in main/projects.ts). */
export const DEFAULT_COLOR = '#737373';
/** The drawing on a tile: the background of the window. */
const DARK = '#141729';

// The name and the colour come from the user's files: only what passed the check reaches a view or a markup.
export const safeColor = (c: unknown): string =>
  typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLOR;
const MAX_IMAGE = 256 * 1024;
/** A project's picture is a raster data: URL of a sensible size, nothing else. */
export const isImage = (s: unknown): s is string =>
  typeof s === 'string' && s.length <= MAX_IMAGE && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(s);

// --- Own icons (t2117) ---
// An .svg file is foreign text, and it never reaches the page: cleanSvg builds new markup out of the shapes and the
// attributes of these lists, each value checked by its own pattern. Everything else (script, foreignObject, image, use,
// style, handlers, links, url(...)) is dropped with its content. Main does the same before it writes the file.
export const MAX_OWN_FILE = 20 * 1024;
export const MAX_OWN = 60;
const SHAPES = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const NUM = /^-?[\d.]+(?:e[-+]?\d+)?(?:px|%)?$/i;
const NUMS = /^[\d\s.,eE+-]*$/;
const COLOR = /^(?:none|currentColor|transparent|#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\))$/i;
const WORD = /^[a-z-]{1,20}$/i;
const ATTRS: Readonly<Record<string, RegExp>> = {
  d: /^[MmLlHhVvCcSsQqTtAaZz\d\s.,eE+-]*$/,
  points: NUMS,
  cx: NUM,
  cy: NUM,
  r: NUM,
  rx: NUM,
  ry: NUM,
  x: NUM,
  y: NUM,
  width: NUM,
  height: NUM,
  x1: NUM,
  y1: NUM,
  x2: NUM,
  y2: NUM,
  transform: /^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([\d\s.,eE+-]*\)[\s,]*)+$/,
  fill: COLOR,
  stroke: COLOR,
  'stroke-width': NUM,
  'stroke-linecap': WORD,
  'stroke-linejoin': WORD,
  'stroke-miterlimit': NUM,
  'stroke-dasharray': NUMS,
  'stroke-dashoffset': NUM,
  'fill-rule': WORD,
  'clip-rule': WORD,
  opacity: NUM,
  'fill-opacity': NUM,
  'stroke-opacity': NUM,
};
/** Of the <svg> root only the look is taken: Feather and Lucide write fill="none" stroke="currentColor" there. */
const ROOT_LOOK = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'fill-rule',
  'opacity',
];

/** The attributes of a tag; `style` is split into properties of the same names. */
const attrsOf = (s: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const k = (m[1] ?? '').toLowerCase();
    const v = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (k === 'style') {
      for (const one of v.split(';')) {
        const i = one.indexOf(':');
        if (i > 0) out[one.slice(0, i).trim().toLowerCase()] = one.slice(i + 1).trim();
      }
    } else if (k === 'viewbox') out['viewBox'] = v;
    else out[k] = v;
  }
  return out;
};
/** The allowed attributes with valid values, as the text of a tag. */
const attrsText = (a: Record<string, string>, only: readonly string[] = Object.keys(ATTRS)): string => {
  let s = '';
  for (const k of only) {
    const v = a[k];
    if (!v || v.length > 8000 || !ATTRS[k]?.test(v) || /url|&|[<>"']/i.test(v)) continue;
    s += ` ${k}="${v}"`;
  }
  return s;
};

export type SvgError = 'big' | 'bad' | 'empty';
export type Clean = { readonly vb: string; readonly body: string; readonly mono: boolean };

/** The text of an .svg file as a safe icon, or what is wrong with it. */
export const cleanSvg = (text: unknown): Clean | { readonly error: SvgError } => {
  if (typeof text !== 'string') return { error: 'bad' };
  if (text.length > MAX_OWN_FILE) return { error: 'big' };
  const src = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<![^>]*>/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '');
  let vb = '';
  let seenRoot = false;
  /** The depth inside a forbidden element: all its content is dropped. */
  let skip = 0;
  /** The open g and svg elements: true is a written <g>. */
  const open: boolean[] = [];
  let shapes = 0;
  let body = '';
  const TAG = /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  for (const m of src.matchAll(TAG)) {
    const close = m[1] === '/';
    const name = (m[2] ?? '').toLowerCase();
    const self = m[4] === '/';
    if (skip) {
      if (!self) skip += close ? -1 : 1;
      continue;
    }
    if (close) {
      if ((name === 'g' || name === 'svg') && open.length && open.pop()) body += '</g>';
      continue;
    }
    const a = attrsOf(m[3] ?? '');
    if (name === 'svg' && !seenRoot) {
      seenRoot = true;
      const n = (a['viewBox'] ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const w = parseFloat(a['width'] ?? '');
      const h = parseFloat(a['height'] ?? '');
      if (n.length === 4 && n.every(Number.isFinite) && (n[2] ?? 0) > 0 && (n[3] ?? 0) > 0) vb = n.join(' ');
      else if (w > 0 && h > 0) vb = `0 0 ${w} ${h}`;
      else vb = '0 0 24 24';
      const look = attrsText(a, ROOT_LOOK);
      if (!self) {
        if (look) body += `<g${look}>`;
        open.push(!!look);
      }
      continue;
    }
    if (!seenRoot) return { error: 'bad' };
    if (name === 'g' || name === 'svg') {
      // A nested <svg> is just a group: its x, y and viewBox are not carried over.
      if (!self) {
        body += `<g${attrsText(a, ['transform', ...ROOT_LOOK, 'fill-opacity', 'stroke-opacity', 'clip-rule'])}>`;
        open.push(true);
      }
      continue;
    }
    if (SHAPES.has(name)) {
      body += `<${name}${attrsText(a)}/>`;
      shapes++;
      // A shape has no content: a <title> inside is skipped.
      if (!self) skip = 1;
      continue;
    }
    if (!self) skip = 1;
  }
  if (!seenRoot) return { error: 'bad' };
  for (const g of open) if (g) body += '</g>';
  if (!shapes) return { error: 'empty' };
  // One colour for the whole drawing, or none: it is painted in the colour of the tab.
  const plain = /^(?:none|currentcolor|transparent)$/i;
  const colors = new Set(
    [...body.matchAll(/ (?:fill|stroke)="([^"]*)"/g)]
      .map((m) => (m[1] ?? '').toLowerCase())
      .filter((c) => !plain.test(c)),
  );
  const mono = colors.size <= 1;
  if (mono)
    body = body.replace(/ (fill|stroke)="([^"]*)"/g, (s: string, k: string, c: string) =>
      plain.test(c) ? s : ` ${k}="currentColor"`,
    );
  if (body.length > MAX_OWN_FILE * 2) return { error: 'big' };
  return { vb, body, mono };
};

const OwnIcon = Schema.Struct({ name: Schema.String, vb: Schema.String, body: Schema.String, mono: Schema.Boolean });
const OwnMap = Schema.Record(Schema.String, OwnIcon);
/** The own icons by id, in the order of main's list. */
export type Own = typeof OwnMap.Type;
export const ownAtom = Atom.make<Own>({}).pipe(Atom.keepAlive);
/** The key a component lists in `reads`; it draws again when an icon is added or removed in any window. */
export const OwnIcons = UiAtom.share(ownAtom, { name: 'OwnIcons', schema: OwnMap });

const OWN_ID = /^my-[0-9a-f]{6,16}$/;
/** A name that is safe to show, from a file name. */
export const ownName = (s: unknown): string =>
  (typeof s === 'string' ? s : '')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '')
    .trim()
    .slice(0, 40) || 'svg';
/** Main's list of own icons, each checked again: neither the file on disk nor the message is trusted. */
export const acceptOwn = (list: unknown): Own => {
  const out: Record<string, Own[string]> = {};
  for (const o of (Array.isArray(list) ? list.slice(0, MAX_OWN) : []) as ReadonlyArray<Record<
    string,
    unknown
  > | null>) {
    if (!o || typeof o['id'] !== 'string' || !OWN_ID.test(o['id'])) continue;
    if (typeof o['vb'] !== 'string' || !/^[\d\s.eE+-]+$/.test(o['vb'])) continue;
    const c = cleanSvg(`<svg viewBox="${o['vb']}">${String(o['body'])}</svg>`);
    if (!('error' in c)) out[o['id']] = { name: ownName(o['name']), ...c };
  }
  return out;
};
export const ownOf = (own: Own, name: string): Own[string] | null =>
  OWN_ID.test(name) && Object.hasOwn(own, name) ? (own[name] ?? null) : null;
/** What can be picked now: the built-in icons, then the own ones. */
export const gridOf = (own: Own): readonly string[] => [...BUILTIN, ...Object.keys(own)];
/** The caption of an icon under the mouse. */
export const titleOf = (tr: Translator, own: Own, name: string): string => {
  const text = TITLES[name];
  return text ? tr.say(text) : (ownOf(own, name)?.name ?? '');
};

// --- Drawing ---
export type IconLook = {
  /** #rrggbb; anything else is the grey. */
  readonly color?: string | undefined;
  readonly size?: number | undefined;
  /** The width of the lines, in units of the viewBox. */
  readonly width?: number | undefined;
};
/** The attributes of the <svg> of an icon and its drawing. An unknown name is a folder. */
const iconOf = (own: Own, name: string, look: IconLook): { attrs: Record<string, string>; body: string } => {
  const c = safeColor(look.color);
  const size = String(look.size ?? 18);
  const mine = ownOf(own, name);
  // An own icon has its own viewBox and fill; one of a single colour takes the tab's through currentColor.
  if (mine)
    return {
      attrs: {
        width: size,
        height: size,
        viewBox: mine.vb,
        fill: mine.mono ? 'currentColor' : '#000',
        color: c,
        'data-own': name,
      },
      body: mine.body,
    };
  return {
    attrs: {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: c,
      // The dots of the palette icon use fill="currentColor".
      color: c,
      'stroke-width': String(look.width ?? 1.75),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    body: (Object.hasOwn(ICONS, name) ? ICONS[name] : ICONS['folder']) as string,
  };
};
/** The icon as text: for the plugins and for the tile. */
export const iconText = (own: Own, name: string, look: IconLook = {}): string => {
  const { attrs, body } = iconOf(own, name, look);
  const text = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg"${text}>${body}</svg>`;
};
/** The icon as an element of a view. */
export const iconView = <M>(h: Html.H<M>, own: Own, name: string, look: IconLook = {}) => {
  const { attrs, body } = iconOf(own, name, look);
  return h
    .el('svg')
    .attrs(attrs)
    .children(...drawing(h, body));
};

/** A drawing of Lucide in the colour of the text; the sheet gives its size. */
export const lucide = <M>(h: Html.H<M>, name: keyof typeof LUCIDE, cls = 'ic') =>
  h
    .el('svg')
    .attrs({
      class: cls,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'data-lucide': name,
      'aria-hidden': 'true',
    })
    .children(...drawing(h, LUCIDE[name]));

const ArtMessage = UiSchema.TaggedEnum({ Broken: { image: Schema.String } });
/**
 * The picture of a project if it has one, else its icon. A picture that passed the check and still cannot be read
 * gives way to the icon (t1659); another picture is tried again.
 */
export const ProjectArt = Html.component({
  name: 'ProjectArt',
  props: Schema.Struct({
    icon: Schema.String,
    image: Schema.optionalKey(Schema.UndefinedOr(Schema.String)),
    color: Schema.optionalKey(Schema.String),
    size: Schema.optionalKey(Schema.Finite),
  }),
  model: Schema.Struct({ broken: Schema.String }),
  message: ArtMessage,
  reads: { own: OwnIcons },
}).make({
  init: () => ({ broken: '' }),
  update: { Broken: (_, { image }) => ({ broken: image }) },
  view: (h, model) => {
    const { icon, image, color, size = 18 } = h.props;
    if (!isImage(image) || image === model.broken) return iconView(h, h.reads.own, icon, { color, size });
    return h.img
      .attrs({ src: image, alt: '', width: String(size), height: String(size), draggable: 'false' })
      .attr('style', 'position:relative;flex:none;display:block;object-fit:contain;border-radius:22%')
      .on('error', ArtMessage.Broken({ image }));
  },
});

/**
 * The icon of a window for the taskbar and Alt-Tab: a coloured tile with a dark drawing, or the project's picture on a
 * white one. A PNG as a data: URL, which the window gives to main.
 */
export const tilePNG = async (own: Own, name: string, color: string, size = 256, image = ''): Promise<string> => {
  const k = size / 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return '';
  // A picture that cannot be read gives the usual tile, else the window has no icon (t1659).
  let picture: HTMLImageElement | null = null;
  if (isImage(image)) {
    picture = new Image();
    picture.src = image;
    try {
      await picture.decode();
    } catch {
      picture = null;
    }
  }
  g.fillStyle = picture ? '#FFFFFF' : safeColor(color);
  g.beginPath();
  g.roundRect(8 * k, 8 * k, 240 * k, 240 * k, 52 * k);
  g.fill();
  if (picture) {
    const fit = (200 * k) / Math.max(picture.naturalWidth, picture.naturalHeight);
    const w = picture.naturalWidth * fit;
    const h = picture.naturalHeight * fit;
    g.drawImage(picture, (size - w) / 2, (size - h) / 2, w, h);
    return canvas.toDataURL('image/png');
  }
  // The lines are thicker than in the window: at 16 points in the taskbar a thin one disappears.
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconText(own, name, { color: DARK, size: 168 * k, width: 2.2 }))}`;
  await img.decode();
  g.drawImage(img, 44 * k, 44 * k, 168 * k, 168 * k);
  return canvas.toDataURL('image/png');
};
