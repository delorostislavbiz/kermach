// A picture file of the person as the picture of a project (docs/renderer-inventory.md S8: t1678, D-680), from
// renderer/dialogs.js `imageFromFile`: a PNG as a data: URL, at most 128 points on the long side, proportions kept.
// What is wrong with a file has its own text (D-039); the legacy page says the same one for everything.
import { Effect, Schema } from 'effect';
import { msg, type Text } from './i18n.ts';

/** In bytes: an icon is 128 points, so this is enough for a large photo. */
export const IMAGE_MAX = 20 * 1024 * 1024;
const SIDE = 128;

export const PictureReason = Schema.Literals(['big', 'notSvg', 'empty', 'unreadable']);
export type PictureReason = typeof PictureReason.Type;
export class PictureError extends Schema.TaggedError<PictureError, { readonly brand: unique symbol }>()(
  'PictureError',
  { reason: PictureReason },
) {}
export const PICTURE_TEXT: Readonly<Record<PictureReason, Text>> = {
  big: msg('dialogs.imageBig', 'The file is larger than 20 MB. Pick a smaller picture'),
  notSvg: msg('dialogs.imageNotSvg', 'The file is named .svg, but there is no svg picture in it'),
  empty: msg('dialogs.imageEmpty', 'The picture is empty: it has no width or no height'),
  unreadable: msg('dialogs.kartinkaNeChitaetsya', 'This file cannot be read as an image'),
};
const bad = (reason: PictureReason) => new PictureError({ reason });

const isSvg = (file: File): boolean => /\.svg$/i.test(file.name || '') || file.type === 'image/svg+xml';

/**
 * The text of an .svg file as a data: URL. It is only ever shown as <img>: scripts and links do not work there. Without a
 * size of its own it gets one from the viewBox: the browser may say 0x0 otherwise.
 */
const svgUrl = (text: string): Effect.Effect<string, PictureError> =>
  Effect.suspend(() => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror'))
      return Effect.fail(bad('notSvg'));
    const sized = (a: string): boolean => /^[\d.]+(px)?$/.test((root.getAttribute(a) || '').trim());
    if (!sized('width') || !sized('height')) {
      const vb = (root.getAttribute('viewBox') || '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const side = (i: number): number => (vb.length === 4 && (vb[i] ?? 0) > 0 ? (vb[i] as number) : SIDE);
      const k = SIDE / Math.max(side(2), side(3));
      root.setAttribute('width', String(Math.round(side(2) * k)));
      root.setAttribute('height', String(Math.round(side(3) * k)));
    }
    return Effect.succeed(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`,
    );
  });

const bytesUrl = (file: File): Effect.Effect<string, PictureError> =>
  Effect.callback((resume) => {
    const r = new FileReader();
    r.onload = () => resume(Effect.succeed(r.result as string));
    r.onerror = () => resume(Effect.fail(bad('unreadable')));
    r.readAsDataURL(file);
    return Effect.sync(() => r.abort());
  });

/** The file as a small PNG. The size is checked before anything is read: a file of gigabytes is not taken into memory. */
export const readPicture = (file: File): Effect.Effect<string, PictureError> =>
  Effect.gen(function* () {
    if (file.size > IMAGE_MAX) return yield* bad('big');
    const svg = isSvg(file);
    const src = svg
      ? yield* Effect.tryPromise({ try: () => file.text(), catch: () => bad('unreadable') }).pipe(
          Effect.flatMap(svgUrl),
        )
      : yield* bytesUrl(file);
    const img = new Image();
    img.src = src;
    yield* Effect.tryPromise({ try: () => img.decode(), catch: () => bad('unreadable') });
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    if (!img.naturalWidth || !img.naturalHeight) return yield* bad('empty');
    // A drawing is stretched to the full size, a photo is only made smaller.
    const k = svg ? SIDE / long : Math.min(1, SIDE / long);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = canvas.getContext('2d');
    if (!g) return yield* bad('unreadable');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return yield* Effect.try({ try: () => canvas.toDataURL('image/png'), catch: () => bad('unreadable') });
  });
