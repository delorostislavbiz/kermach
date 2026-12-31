// "Settings", the bottom of the window (docs/renderer-inventory.md S24, S25, t1623, t1648, t2153): the line of the update with its
// bar and five buttons, "Stop all", the version, "Check for updates", "Reset" and "Close". From renderer/dialogs.js `settings`,
// the lines 1467–1575 and 118.
// - The check goes only by a click (t1623). The question of the install is inside this window: a window of its own would close
//   "Settings", and "Cancel" would not leave everything as it was.
// - The progress of the download is the event `update:progress`; it is taken only while this window downloads.
// - Closing the window cancels a download that runs, once, however it is closed (the legacy `settings` does so in its tail,
//   dialogs.js:1569). Main decides whether there is anything to cancel: it leaves alone a download that another window asked
//   for and an install that runs (t1648). The cancel is sent when the footer goes away, so it is not sent while the window is open.
// - "Stop all" is for the looks Kermach and Termius Dark; the style sheet hides it in the others (shared/css/dialogs.css).
// - The three parts are siblings in the body of the legacy window, here one component with a root `display:contents`.
import { Effect, Layer, Schema, Stream } from 'effect';
import { Command, Component, Subscription, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { AppStopAll, UpdateCancel, UpdateCheck, UpdateDownload, UpdateInstall, UpdateOpen } from '../../adapter/app.ts';
import { AppClient } from '../../adapter/clients.ts';
import { EventHub } from '../../adapter/events.ts';
import { errorText } from '../error-text.ts';
import { Lang, translator } from '../i18n.ts';
import { errorSign } from '../sign.ts';
import { TESTID } from '../testids.ts';

export const FooterEvents = UiSchema.TaggedEnum({ Reset: {}, Close: {} });

/** The buttons of the line of the update. */
const Button = Schema.Literals(['link', 'get', 'stop', 'no', 'yes']);
type Button = typeof Button.Type;
/** What the line of the update says. */
const Note = Schema.Literals([
  'checking',
  'latest',
  'none',
  'new',
  'limit',
  'http',
  'bad',
  'net',
  'progress',
  'confirm',
  'canceled',
  'busy',
  'digest',
  'nodigest',
  'url',
  'dlfail',
  'starting',
  'stale',
  'runfail',
]);

const NoButton = Html.ref('SettingsUpdateNo', 'button');

const Msg = UiSchema.TaggedEnum({
  ClickedCheck: {},
  /** The answer of the check, as main gave it (the state, and more than the contract says). */
  Checked: { answer: Schema.Unknown },
  CheckFailed: {},
  ClickedLink: {},
  ClickedGet: {},
  Progress: { percent: Schema.Finite },
  /** The download is over: '' it is there, else the reason main gave. */
  Downloaded: { error: Schema.String },
  ClickedStop: {},
  ClickedNo: {},
  ClickedYes: {},
  Installed: { error: Schema.NullOr(Schema.String) },
  ClickedStopAll: {},
  StoppedAll: { stopping: Schema.Boolean },
  StopAllFailed: { text: Schema.NullOr(Schema.String) },
  ClickedReset: {},
  ClickedClose: {},
  Done: {},
});

/** The reason of a failed call of main, '' for a call that did not reach it or was refused. */
const reasonOf = (e: { readonly _tag: string; readonly reason?: string; readonly message?: string }): string =>
  e._tag === 'IpcError' && e.reason === 'answer' ? (e.message ?? '') : '';

const record = (answer: unknown): Record<string, unknown> =>
  typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};

const FooterView = Html.component({
  name: 'SettingsFooter',
  props: Schema.Struct({ version: Schema.String }),
  model: Schema.Struct({
    /** The line of the update is shown. */
    open: Schema.Boolean,
    note: Schema.NullOr(Note),
    /** The version that is offered, the code of an answer of GitHub, the per cent of the download. */
    v: Schema.String,
    code: Schema.String,
    percent: Schema.Finite,
    buttons: Schema.Array(Button),
    /** The file of the new version is on the disk already. */
    fetched: Schema.Boolean,
    /** "Check for updates" is off: a check or a download is under way. */
    busy: Schema.Boolean,
    /** "Stop all" is off, and what main said of it (sticky, as in the legacy window). */
    stopping: Schema.Boolean,
    stopText: Schema.String,
  }),
  message: Msg,
  events: FooterEvents,
  reads: { lang: Lang },
}).make({
  init: ($) =>
    $.set({
      open: false,
      note: null,
      v: '',
      code: '',
      percent: 0,
      buttons: [],
      fetched: false,
      busy: false,
      stopping: false,
      stopText: '',
    }),
  subscriptions: () => [
    // The progress is taken while the bar is on.
    Subscription.make(
      'progress',
      Stream.unwrap(Effect.map(EventHub, (hub) => hub.stream('update:progress'))).pipe(
        Stream.map((percent) => Msg.Progress({ percent: Number(percent) })),
      ),
    ),
    // The window goes away: a download that runs is cancelled (never while the window is open).
    Subscription.make(
      'close',
      Stream.never.pipe(
        Stream.ensuring(
          Effect.gen(function* () {
            const client = yield* AppClient;
            yield* Effect.ignore(client('update:cancel', [] as never));
          }),
        ),
      ),
    ),
  ],
  update: ($, message) => {
    const { model } = $;
    const only = (...buttons: Button[]) => ({ open: true, buttons });
    const note = (kind: typeof Note.Type, ...buttons: Button[]) => ({ ...model, note: kind, ...only(...buttons) });
    /** The question of the install: the focus goes to "Cancel". */
    const ask = (more: Partial<typeof model> = {}) =>
      $.set({ ...model, ...more, note: 'confirm', ...only('no', 'yes') }).run(
        HtmlCommand.focus(NoButton, () => Msg.Done()),
      );
    return Msg.match(message, {
      ClickedCheck: () =>
        $.set({ ...model, busy: true, fetched: false, note: 'checking', ...only() }).run(
          UpdateCheck.make().pipe(
            Command.match({ onSuccess: (answer) => Msg.Checked({ answer }), onFailure: () => Msg.CheckFailed() }),
          ),
        ),
      Checked: ({ answer }) => {
        const r = record(answer);
        const done = { ...model, busy: false };
        const at = (kind: typeof Note.Type, ...buttons: Button[]) => ({ ...done, note: kind, ...only(...buttons) });
        if (r['state'] === 'latest') return at('latest');
        if (r['state'] === 'none') return at('none');
        if (r['state'] === 'new')
          return {
            ...at('new', ...(r['canInstall'] ? (['link', 'get'] as const) : (['link'] as const))),
            v: String(r['version']),
            fetched: !!r['fetched'],
          };
        const kind = r['kind'];
        if (kind === 'limit') return at('limit');
        if (kind === 'http') return { ...at('http'), code: String(r['code']) };
        if (kind === 'bad') return at('bad');
        return at('net');
      },
      CheckFailed: () => ({ ...note('net'), busy: false }),
      ClickedLink: () =>
        $.run(UpdateOpen.make().pipe(Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }))),
      ClickedGet: () =>
        model.fetched
          ? ask()
          : $.set({ ...model, busy: true, percent: 0, note: 'progress', ...only('stop') }).run(
              UpdateDownload.make().pipe(
                Command.match({
                  onSuccess: () => Msg.Downloaded({ error: '' }),
                  onFailure: (e) => Msg.Downloaded({ error: reasonOf(e) || 'net' }),
                }),
              ),
            ),
      Progress: ({ percent }) => (model.note === 'progress' ? $.evolve({ percent }) : model),
      Downloaded: ({ error }) => {
        const done = { ...model, busy: false };
        if (!error) return ask({ busy: false, fetched: true });
        const at = (kind: typeof Note.Type, ...buttons: Button[]) => ({ ...done, note: kind, ...only(...buttons) });
        if (error === 'cancel') return at('canceled', 'link', 'get');
        if (error === 'busy') return at('busy', 'link', 'get');
        if (error === 'digest') return at('digest', 'link');
        if (error === 'nodigest') return at('nodigest', 'link');
        if (error === 'url') return at('url', 'link');
        return at('dlfail', 'link');
      },
      ClickedStop: () =>
        $.run(UpdateCancel.make().pipe(Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }))),
      ClickedNo: () => note('new', 'link', 'get'),
      ClickedYes: () =>
        $.set({ ...model, note: 'starting', ...only() }).run(
          UpdateInstall.make().pipe(
            Command.match({
              onSuccess: () => Msg.Installed({ error: null }),
              onFailure: (e) => Msg.Installed({ error: reasonOf(e) || 'run' }),
            }),
          ),
        ),
      Installed: ({ error }) =>
        error === null
          ? model
          : error === 'stale'
            ? { ...note('stale', 'link'), fetched: false }
            : { ...note('runfail', 'link'), fetched: false },
      ClickedStopAll: () =>
        $.evolve({ stopping: true }).run(
          AppStopAll.make().pipe(
            Command.match({
              onSuccess: (stopping) => Msg.StoppedAll({ stopping: stopping === true }),
              // `{ error }` of main is shown; a call that never reached it leaves the button off, as in the legacy window.
              onFailure: (e) => Msg.StopAllFailed({ text: reasonOf(e) ? errorText(e) : null }),
            }),
          ),
        ),
      StoppedAll: ({ stopping }) => (stopping ? model : { ...model, stopping: false }),
      StopAllFailed: ({ text }) => (text === null ? model : { ...model, stopping: false, stopText: text }),
      ClickedReset: () => $.emit(FooterEvents.Reset()),
      ClickedClose: () => $.emit(FooterEvents.Close()),
      Done: () => model,
    });
  },
  view: (h, model) => {
    const { t } = translator(h.reads.lang);
    const { version } = h.props;
    const on = (b: Button) => model.buttons.includes(b);
    const text = () => {
      const { v, code, percent } = model;
      switch (model.note) {
        case 'checking':
          return t('dialogs.updChecking', 'Checking…');
        case 'latest':
          return t('dialogs.updLatest', 'You have the latest version');
        case 'none':
          return t('dialogs.updNone', 'There is no release for this system on GitHub');
        case 'new':
          return t('dialogs.updNew', 'A new version is available: {v}', { v });
        case 'limit':
          return t(
            'dialogs.updLimit',
            'GitHub has limited the requests for now. Try later, an hour is usually enough.',
          );
        case 'http':
          return t('dialogs.updHttp', 'GitHub answered with the error {c}. Try later.', { c: code });
        case 'bad':
          return t('dialogs.updBad', 'GitHub sent an answer that cannot be read. Try later.');
        case 'net':
          return t('dialogs.updNet', 'No connection to GitHub. Check the internet and try again.');
        case 'progress':
          return t('dialogs.updProgress', 'Downloading: {p} %', { p: percent });
        case 'confirm':
          return t(
            'dialogs.updConfirm',
            'Version {v} is downloaded. To install it the program closes and the agents stop. When the new version starts, the tabs come back. Claude and Codex continue the conversation if it is found on the disk. The other agents start anew, usually with a new conversation. Install now?',
            { v },
          );
        case 'canceled':
          return t('dialogs.updCanceled', 'The download is cancelled, the file is deleted');
        case 'busy':
          return t(
            'dialogs.updBusy',
            'The file is already being downloaded in another window. When it is done, press the button again.',
          );
        case 'digest':
          return t(
            'dialogs.updDigest',
            'The checksum of the file did not match, the file is deleted and not run. Download the version from the release page.',
          );
        case 'nodigest':
          return t(
            'dialogs.updNoDigest',
            'GitHub did not give the checksum of the file, so it cannot be checked. The file is deleted and not run. Download the version from the release page.',
          );
        case 'url':
          return t(
            'dialogs.updUrl',
            'The file is offered from a foreign address, the download is stopped. Download the version from the release page.',
          );
        case 'dlfail':
          return t(
            'dialogs.updDlFail',
            'The file was not downloaded. Try again or download the version from the release page.',
          );
        case 'starting':
          return t('dialogs.updStarting', 'Starting the install. The program closes soon.');
        case 'stale':
          return t(
            'dialogs.updStale',
            'Version {v} is not the latest any more, its file is deleted and not run. Press «Check for updates».',
            { v },
          );
        case 'runfail':
          return t('dialogs.updRunFail', 'The install did not start. Download the version from the release page.');
        default:
          return '';
      }
    };
    const button = (id: Button, name: string, testid: string, more?: string) =>
      h.button.class(name, more).attrs({ 'data-testid': testid, hidden: on(id) ? undefined : '' });
    return h.div.attr('style', 'display:contents').children(
      h.div
        .class('upd')
        .attrs({
          'data-testid': TESTID.settingsUpdateNote,
          style: 'padding:0 0 8px;font-size:12px;overflow-wrap:anywhere',
          hidden: model.open ? undefined : '',
        })
        .children(
          h.div.class('updm').children(text()),
          h.progress.class('updp').attrs({
            'data-testid': TESTID.settingsUpdateBar,
            max: '100',
            value: String(model.percent),
            style: 'width:100%;margin-top:6px',
            hidden: on('stop') ? undefined : '',
          }),
          h.div
            .class('btns', 'upb')
            .attr('style', 'justify-content:flex-start;flex-wrap:wrap;margin-top:6px')
            .children(
              button('link', 'updl', TESTID.settingsUpdatePage)
                .on('click', Msg.ClickedLink())
                .children(t('dialogs.updPage', 'Release page')),
              button('get', 'updg', TESTID.settingsUpdateGet)
                .on('click', Msg.ClickedGet())
                .children(
                  model.fetched ? t('dialogs.updInstall', 'Install') : t('dialogs.updGet', 'Download and install'),
                ),
              button('stop', 'upds', TESTID.settingsUpdateStop)
                .on('click', Msg.ClickedStop())
                .children(t('common.cancel', 'Cancel')),
              button('no', 'updn', TESTID.settingsUpdateNo)
                .ref(NoButton)
                .on('click', Msg.ClickedNo())
                .children(t('common.cancel', 'Cancel')),
              button('yes', 'updy', TESTID.settingsUpdateYes, 'ok')
                .on('click', Msg.ClickedYes())
                .children(t('dialogs.updYes', 'Close the program and install')),
            ),
        ),
      h.div.class('stopr').children(
        h.button
          .class('stopall')
          .attrs({ 'data-testid': TESTID.settingsStopAll })
          .disabled(model.stopping)
          .on('click', Msg.ClickedStopAll())
          .children(t('projects.ostanovitVse', 'Stop all')),
        h.span
          .class('hint', 'stoph', model.stopText && 'bad')
          .attr('data-testid', TESTID.settingsStopNote)
          .children(
            model.stopText && errorSign(h),
            model.stopText ||
              t(
                'projects.zakrytProgrammuVseVkladki',
                'Closes the program and all tabs. Agents stop; if one is working, you will be asked first.',
              ),
          ),
      ),
      h.div.class('btns').children(
        h.span
          .class('ver', 'set-off')
          .attrs({ 'data-testid': TESTID.settingsVersion, style: 'align-self:center' })
          .children(version ? `Kermach ${version}` : ''),
        h.button
          .class('upchk')
          .attrs({ 'data-testid': TESTID.settingsUpdateCheck, style: 'margin-right:auto' })
          .disabled(model.busy)
          .on('click', Msg.ClickedCheck())
          .children(t('dialogs.updCheck', 'Check for updates')),
        h.button
          .class('reset')
          .attr('data-testid', TESTID.settingsReset)
          .on('click', Msg.ClickedReset())
          .children(t('dialogs.sbrosit', 'Reset')),
        h.button
          .class('cancel', 'ok')
          .attr('data-testid', TESTID.dialogCancel)
          .on('click', Msg.ClickedClose())
          .children(t('common.close', 'Close')),
      ),
    );
  },
});

export const Footer = FooterView.pipe(
  Component.provide(
    Layer.mergeAll(
      UpdateCheck.layer,
      UpdateDownload.layer,
      UpdateCancel.layer,
      UpdateInstall.layer,
      UpdateOpen.layer,
      AppStopAll.layer,
    ),
  ),
);
