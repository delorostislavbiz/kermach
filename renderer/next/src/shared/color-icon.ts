// "Color and icon" of a terminal or a project, with a name for a folder just added (docs/renderer-inventory.md S9: t484,
// t1212, t1662, t1678, t2117), from renderer/dialogs.js `colorIcon`. At the top is how it will look in the list.
//   model.looking && ColorIcon(h, { props: { name, sub, color, icon, image: p.image ?? '' },
//                                   onEmit: { Closed: ({ look }) => Msg.Looked({ look }) } })
// - `look` is null when cancelled, else `{ color, icon }`, with `image` ('' is no picture) when the prop `image` was given
//   (a project), and with `name` when `rename` was.
// - It needs nothing around it but the services of a page (mount.ts).
import { Effect, Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { Lang, translator } from './i18n.ts';
import { BUILTIN, OwnIcons, PALETTE, ProjectArt, gridOf, iconView, safeColor, titleOf } from './icons.ts';
import { Look } from './look.ts';
import { Modal } from './modal.ts';
import { OWN_ICON_TEXT, OwnIconAdd, OwnIconReason, OwnIconRemove } from './own-icons.ts';
import { PICTURE_TEXT, PictureReason, readPicture } from './picture.ts';
import { TESTID } from './testids.ts';
import { tone } from './tone.ts';

const sameColor = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** The check mark on a colour (t484): dark or white, the one with the higher contrast by WCAG. */
export const checkOn = (c: string): string => {
  const DARK = 0x141729;
  if (!/^#[0-9a-f]{6}$/i.test(c)) return '#141729';
  const lin = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (n: number): number =>
    0.2126 * lin(((n >> 16) & 255) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255);
  const l = lum(parseInt(c.slice(1), 16));
  return (l + 0.05) / (lum(DARK) + 0.05) >= 1.05 / (l + 0.05) ? '#141729' : '#FFFFFF';
};

const ChosenLook = Schema.Struct({
  color: Schema.String,
  icon: Schema.String,
  image: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
});
export type ChosenLook = typeof ChosenLook.Type;
/** What the dialog answers; null is "Cancel". */
export const LookChoice = Schema.NullOr(ChosenLook);
export const ColorIconEvents = UiSchema.TaggedEnum({ Closed: { look: LookChoice } });

const Files = Schema.Array(Schema.instanceOf(File));
const ColorIconMessage = UiSchema.TaggedEnum({
  Colored: { color: Schema.String },
  Chose: { icon: Schema.String },
  Searched: { text: Schema.String },
  Named: { name: Schema.String },
  PressedPicture: {},
  PressedOwn: {},
  Opened: {},
  ChosePicture: { files: Files },
  ReadPicture: { image: Schema.String },
  FailedPicture: { reason: PictureReason },
  ChoseOwn: { files: Files },
  AddedOwn: { id: Schema.String },
  FailedOwn: { reason: OwnIconReason },
  PressedRemove: { id: Schema.String },
  RemovedOwn: { ids: Schema.Array(Schema.String) },
  Agreed: {},
  Left: {},
});

/** Reads the file of a picture; another choice stops it. */
export const PictureRead = Command.make(
  'dialogs/PictureRead',
  { args: { file: Schema.instanceOf(File) }, mode: 'switch' },
  ({ file }) =>
    readPicture(file).pipe(
      Effect.match({
        onSuccess: (image) => ColorIconMessage.ReadPicture({ image }),
        onFailure: ({ reason }) => ColorIconMessage.FailedPicture({ reason }),
      }),
    ),
);
const PictureFile = Html.ref('PictureFile', 'input');
const OwnFile = Html.ref('OwnFile', 'input');

const ColorIconView = Html.component({
  name: 'ColorIcon',
  props: Schema.Struct({
    name: Schema.String,
    /** The second line of the sample: the path of a project, what runs in a terminal. */
    sub: Schema.String,
    subColor: Schema.optionalKey(Schema.String),
    color: Schema.String,
    icon: Schema.String,
    /** Only for a project: its picture, '' without one. It brings the button "Upload image". */
    image: Schema.optionalKey(Schema.String),
    /** With a field for the name. */
    rename: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Struct({
    color: Schema.String,
    icon: Schema.String,
    image: Schema.String,
    name: Schema.String,
    search: Schema.String,
    pictureError: Schema.NullOr(PictureReason),
    ownError: Schema.NullOr(OwnIconReason),
  }),
  message: ColorIconMessage,
  events: ColorIconEvents,
  reads: { lang: Lang, look: Look, own: OwnIcons },
}).make({
  init: ({ props }) => ({
    color: safeColor(props.color),
    icon: props.icon,
    image: props.image ?? '',
    name: props.name,
    search: '',
    pictureError: null,
    ownError: null,
  }),
  update: ($, message) => {
    const model = $.model;
    // An icon that is not there any more, or never was, is a folder.
    const known = (icon: string, own: readonly string[]): boolean => BUILTIN.includes(icon) || own.includes(icon);
    const iconOr = (icon: string, own: readonly string[]): string => (known(icon, own) ? icon : 'folder');
    return ColorIconMessage.match(message, {
      Colored: ({ color }) => ({ ...model, color: safeColor(color) }),
      Chose: ({ icon }) => ({ ...model, icon, image: '' }),
      Searched: ({ text }) => ({ ...model, search: text }),
      Named: ({ name }) => ({ ...model, name }),
      PressedPicture: () => $.run(HtmlCommand.showPicker(PictureFile, () => ColorIconMessage.Opened())),
      PressedOwn: () => $.run(HtmlCommand.showPicker(OwnFile, () => ColorIconMessage.Opened())),
      Opened: () => model,
      ChosePicture: ({ files: [file] }) =>
        file ? $.set({ ...model, pictureError: null }).run(PictureRead.make({ file })) : model,
      ReadPicture: ({ image }) => ({ ...model, image }),
      FailedPicture: ({ reason }) => ({ ...model, pictureError: reason }),
      ChoseOwn: ({ files: [file] }) =>
        file
          ? $.set({ ...model, ownError: null }).run(
              OwnIconAdd.make({ file }).pipe(
                Command.match({
                  onSuccess: (id) => ColorIconMessage.AddedOwn({ id }),
                  onFailure: ({ reason }) => ColorIconMessage.FailedOwn({ reason }),
                }),
              ),
            )
          : model,
      AddedOwn: ({ id }) => ({ ...model, icon: id, image: '' }),
      FailedOwn: ({ reason }) => ({ ...model, ownError: reason }),
      PressedRemove: ({ id }) =>
        $.run(
          OwnIconRemove.make({ id }).pipe(
            Command.match({
              onSuccess: (ids) => ColorIconMessage.RemovedOwn({ ids }),
              // Nothing was removed: the icon stays in the row.
              onFailure: () => ColorIconMessage.Opened(),
            }),
          ),
        ),
      RemovedOwn: ({ ids }) => (known(model.icon, ids) ? model : { ...model, icon: iconOr($.props.icon, ids) }),
      Left: () => $.emit(ColorIconEvents.Closed({ look: null })),
      Agreed: () => {
        const name = model.name.trim();
        if ($.props.rename && !name) return model;
        return $.emit(
          ColorIconEvents.Closed({
            look: {
              color: model.color,
              icon: iconOr(model.icon, Object.keys($.reads.own)),
              ...($.props.image === undefined ? {} : { image: model.image }),
              ...($.props.rename ? { name } : {}),
            },
          }),
        );
      },
    });
  },
  view: (h, model) => {
    const { name, sub, subColor, rename = false, image: given } = h.props;
    const { lang, look, own } = h.reads;
    const tr = translator(lang);
    const { t } = tr;
    const text = tone(look, 'text', '#C9D0DC');
    const muted = tone(look, 'muted', '#8D91A5');
    const danger = tone(look, 'danger', '#F24E50');
    const { color, image } = model;
    const icon = gridOf(own).includes(model.icon) ? model.icon : 'folder';
    const inPalette = PALETTE.some((c) => sameColor(c, color));

    const cap = (s: string) => h.div.class('cap').children(s);
    const swatch = (c: string) => {
      const on = sameColor(c, color);
      return h.div
        .key(c)
        .class('sw', on && 'on')
        .attrs({ 'data-c': c, style: `background:${c}`, title: c })
        .on('click', ColorIconMessage.Colored({ color: c }))
        .children(on ? iconView(h, own, 'check', { color: checkOn(c), size: 14 }) : null);
    };
    /** A cell of the grid; with `mine` a cell of "My icons", with the cross that removes it. */
    const cell = (n: string, mine = false) => {
      const on = n === icon && !image;
      return h.div
        .key(n)
        .class('g', on && 'on')
        .attrs({ 'data-n': n, title: titleOf(tr, own, n) || n })
        .on('click', ColorIconMessage.Chose({ icon: n }))
        .children(
          iconView(h, own, n, { color: on ? color : text, size: 18 }),
          mine
            ? h.b
                .class('del')
                .attrs({ 'data-del': n, title: t('dialogs.ownIconDel', 'Remove from my icons') })
                .on('click', ColorIconMessage.PressedRemove({ id: n }))
                .children(iconView(h, own, 'close', { color: text, size: 9, width: 2.5 }))
            : null,
        );
    };
    const f = model.search.trim().toLowerCase();
    const shown = f ? BUILTIN.filter((n) => n.includes(f) || titleOf(tr, own, n).toLowerCase().includes(f)) : BUILTIN;

    return Modal(h, {
      props: {
        title: rename
          ? t('dialogs.cvetZnachokIImya', 'Color, icon and name')
          : t('dialogs.cvetIZnachok', 'Color and icon'),
        width: 520,
        kind: 'ci',
        color,
        enter: true,
      },
      onEmit: { Cancelled: () => ColorIconMessage.Left(), Entered: () => ColorIconMessage.Agreed() },
      slots: {
        body: [
          rename
            ? h.div.class('sec').children(
                cap(t('dialogs.imya', 'Name')),
                h.input
                  .class('field', 'ci-name')
                  .attrs({ 'data-testid': TESTID.dialogField, 'data-focus': '', spellcheck: 'false', maxlength: '60' })
                  .value(model.name)
                  .on('input', ({ value }) => ColorIconMessage.Named({ name: value })),
              )
            : null,
          h.div.class('sec').children(
            cap(t('dialogs.takBudetVyglyadetV', 'This is how it will look in the list')),
            h.div.class('prev').children(
              h.div.class('strip').attr('style', `background:${color}`),
              h.span.class('pic').children(ProjectArt(h, { props: { icon, image, color, size: 18 } })),
              h.div.class('text').children(
                h.div.class('n').children((rename && model.name.trim()) || name),
                h.div
                  .class('s')
                  .attr('style', `color:${safeColor(subColor || muted)}`)
                  .children(sub),
              ),
            ),
          ),
          h.div.class('sec').children(
            cap(t('dialogs.cvet', 'Color')),
            h.div.class('pal').children(
              ...PALETTE.map(swatch),
              h.label
                .class('own', !inPalette && 'on')
                .attr('title', t('dialogs.vybratLyuboyCvet', 'Pick any color'))
                .children(
                  h.b.class('plus').children(iconView(h, own, 'plus', { color: text, size: 12 })),
                  h.i
                    .attr('style', `background:${color}`)
                    .children(inPalette ? null : iconView(h, own, 'check', { color: checkOn(color), size: 12 })),
                  h.span(t('dialogs.svoyCvet', 'Custom color')),
                  // The system's picker: the colour changes while it is open.
                  h.input
                    .attrs({ type: 'color', tabindex: '-1' })
                    .value(color.toLowerCase())
                    .on('input', ({ value }) => ColorIconMessage.Colored({ color: value })),
                ),
            ),
          ),
          h.div.class('sec').children(
            h.div.class('head').children(
              cap(t('dialogs.znachok', 'Icon')),
              h.label.class('find').children(
                iconView(h, own, 'search', { color: muted, size: 13 }),
                h.input
                  .attrs({ placeholder: t('dialogs.poiskZnachka', 'Search icons'), spellcheck: 'false' })
                  .value(model.search)
                  .on('input', ({ value }) => ColorIconMessage.Searched({ text: value })),
              ),
            ),
            given === undefined
              ? null
              : h.div
                  .class('ci-image')
                  .attr('style', 'display:flex;align-items:center;gap:10px;margin-bottom:8px')
                  .children(
                    h.button
                      .class('bbtn', 'ci-upload')
                      .attr('type', 'button')
                      .on('click', ColorIconMessage.PressedPicture())
                      .children(t('dialogs.zagruzitKartinku', 'Upload image')),
                    h.span
                      .class('ci-image-err')
                      .attr('style', `color:${danger};font-size:12px`)
                      .children(model.pictureError ? tr.say(PICTURE_TEXT[model.pictureError]) : ''),
                    h.input
                      .ref(PictureFile)
                      .attrs({ type: 'file', accept: 'image/*,.svg,image/svg+xml', hidden: '' })
                      // Emptied after each choice, so the same file can be chosen again.
                      .value('')
                      .on('change', ({ files }) => ColorIconMessage.ChosePicture({ files })),
                  ),
            h.div.class('ci-own').children(
              h.span
                .class('mine')
                .attr('style', 'display:contents')
                .children(...Object.keys(own).map((n) => cell(n, true))),
              h.button
                .class('bbtn', 'ci-own-add')
                .attrs({
                  type: 'button',
                  title: t(
                    'dialogs.ownIconHint',
                    'An .svg file up to 20 KB: shapes only, no scripts or links. A single-colour icon takes the tab colour',
                  ),
                })
                .on('click', ColorIconMessage.PressedOwn())
                .children(t('dialogs.ownIcon', 'Custom icon…')),
              h.span
                .class('ci-own-err')
                .attr('style', `color:${danger}`)
                .children(model.ownError ? tr.say(OWN_ICON_TEXT[model.ownError]) : ''),
              h.input
                .ref(OwnFile)
                .attrs({ type: 'file', accept: '.svg,image/svg+xml', hidden: '' })
                .value('')
                .on('change', ({ files }) => ColorIconMessage.ChoseOwn({ files })),
            ),
            h.div
              .class('grid')
              .children(
                ...(shown.length
                  ? shown.map((n) => cell(n))
                  : [h.div.class('none').children(t('dialogs.takogoZnachkaNet', 'No such icon'))]),
              ),
          ),
          h.div.class('btns').children(
            h.button
              .class('cancel')
              .attr('data-testid', TESTID.dialogCancel)
              .on('click', ColorIconMessage.Left())
              .children(t('common.cancel', 'Cancel')),
            h.button
              .class('ok')
              .attr('data-testid', TESTID.dialogOk)
              .disabled(rename && !model.name.trim())
              .on('click', ColorIconMessage.Agreed())
              .children(t('common.done', 'Done')),
          ),
        ],
      },
    });
  },
});

export const ColorIcon = ColorIconView.pipe(Component.provide(Layer.mergeAll(OwnIconAdd.layer, OwnIconRemove.layer)));
