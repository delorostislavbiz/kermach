// "Settings", the section "Telegram" (docs/renderer-inventory.md S23, t1496, t1527): the token of the person's own bot, the group
// and its owner, the code that makes someone the owner, the minutes before a question goes to Telegram, and "Check". From
// renderer/dialogs.js `settings`, the lines 1415–1465.
// - Everything goes to main as `settings:set { telegramOp }`, and main answers with the state of Telegram. The token is kept
//   encrypted; the window sees only `masked`. As in "API credits" the typed token is in the model until main has taken it,
//   then it is gone; it is in no log line.
// - The group and the owner are found by "Check"; the fields only show them. The code is shown while there is no group and
//   no owner; whoever sends it to the group becomes the owner.
// - A field with the cursor is not drawn anew from the answer. Enter in the token does not save: the frame of the
//   window takes it first, as in the legacy window.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { TelegramOp } from '../../adapter/settings.ts';
import { Lang, translator } from '../i18n.ts';
import { errorSign } from '../sign.ts';
import { TESTID } from '../testids.ts';
import { SectionProps, onLeave, pane, whyOf } from './section.ts';

const State = Schema.Struct({
  has: Schema.Boolean,
  masked: Schema.String,
  chat: Schema.String,
  owner: Schema.String,
  code: Schema.String,
  codeChanged: Schema.Boolean,
  dupMin: Schema.String,
});
type State = typeof State.Type;
const Result = Schema.Struct({
  kind: Schema.Literals(['none', 'checking', 'ok', 'fail']),
  err: Schema.String,
  /** `data-ok` of the line: it stays when the line is emptied (dialogs.js:1446). */
  ok: Schema.Literals(['', '0', '1']),
});

/** The state of an answer of main; null for an answer that is none. */
export const stateOf = (answer: unknown): State | null => {
  if (typeof answer !== 'object' || answer === null) return null;
  const r = answer as Record<string, unknown>;
  return {
    has: !!r['has'],
    masked: String(r['masked'] ?? ''),
    chat: String(r['chat'] ?? ''),
    owner: String(r['owner'] ?? ''),
    code: String(r['code'] ?? ''),
    codeChanged: !!r['codeChanged'],
    dupMin: String(r['dupMin']),
  };
};

const Msg = UiSchema.TaggedEnum({
  Typed: { field: Schema.String, text: Schema.String },
  Focused: { field: Schema.String },
  Left: { field: Schema.String },
  /** main answered a `get`; `Saved`, a write: the token is emptied and so is the line of the check. */
  Got: { answer: Schema.Unknown },
  Saved: { answer: Schema.Unknown },
  Failed: { text: Schema.String },
  ClickedSave: {},
  ClickedDelete: {},
  ClickedNewCode: {},
  ChangedMinutes: { text: Schema.String },
  ClickedCheck: {},
  /** The answer of "Check": whether the test message went, and the state or the reason. */
  Checked: { ok: Schema.Boolean, answer: Schema.Unknown, err: Schema.String },
  Done: {},
});

const op = (o: Record<string, unknown>) =>
  TelegramOp.make({ op: o }).pipe(
    Command.match({ onSuccess: (answer) => Msg.Saved({ answer }), onFailure: (e) => Msg.Failed({ text: whyOf(e) }) }),
  );

const TelegramView = Html.component({
  name: 'SettingsTelegram',
  props: SectionProps,
  model: Schema.Struct({
    /** null until main answers. */
    state: Schema.NullOr(State),
    error: Schema.String,
    typed: Schema.Record(Schema.String, Schema.String),
    focus: Schema.String,
    result: Result,
    /** "Check" is off: no token, or a check is under way. */
    checkOff: Schema.Boolean,
  }),
  message: Msg,
  reads: { lang: Lang },
}).make({
  init: ($) =>
    $.set({
      state: null,
      error: '',
      typed: {},
      focus: '',
      result: { kind: 'none' as const, err: '', ok: '' },
      checkOff: false,
    }).run(
      TelegramOp.make({ op: { op: 'get' } }).pipe(
        Command.match({ onSuccess: (answer) => Msg.Got({ answer }), onFailure: () => Msg.Done() }),
      ),
    ),
  update: ($, message) => {
    const { model } = $;
    const { typed } = model;
    const paint = (answer: unknown) => {
      const s = stateOf(answer);
      if (!s) return { ...model, error: '' };
      // A field with the cursor keeps what it shows.
      const next = { ...typed };
      if (model.focus === 'dup') next['dup'] = typed['dup'] ?? model.state?.dupMin ?? '';
      else delete next['dup'];
      return { ...model, state: s, error: '', typed: next, checkOff: !s.has };
    };
    return Msg.match(message, {
      Typed: ({ field, text }) => ({ ...model, typed: { ...typed, [field]: text } }),
      Focused: ({ field }) => ({ ...model, focus: field }),
      Left: ({ field }) => (model.focus === field ? { ...model, focus: '' } : model),
      Got: ({ answer }) => paint(answer),
      Saved: ({ answer }) => {
        const painted = paint(answer);
        if (!stateOf(answer)) return painted;
        const { token: _token, ...rest } = painted.typed;
        return { ...painted, typed: rest, result: { ...model.result, kind: 'none' as const, err: '' } };
      },
      Failed: ({ text }) => ({ ...model, error: text }),
      ClickedSave: () => ((typed['token'] ?? '').trim() ? $.run(op({ op: 'save', token: typed['token'] })) : model),
      ClickedDelete: () => $.run(op({ op: 'clear' })),
      ClickedNewCode: () => $.run(op({ op: 'code' })),
      ChangedMinutes: ({ text }) => $.run(op({ op: 'save', dupMin: Number(text) })),
      ClickedCheck: () =>
        $.evolve({ checkOff: true, result: { ...model.result, kind: 'checking' as const, err: '' } }).run(
          TelegramOp.make({ op: { op: 'check' } }).pipe(
            Command.match({
              onSuccess: (answer) =>
                Msg.Checked({
                  ok: (answer as { ok?: unknown } | null)?.ok === true,
                  answer,
                  err: String((answer as { error?: unknown } | null)?.error || '?'),
                }),
              onFailure: (e) => Msg.Checked({ ok: false, answer: null, err: whyOf(e) || '?' }),
            }),
          ),
        ),
      // "Check" is on again when it is over, also without a token (dialogs.js:1464).
      Checked: ({ ok, answer, err }) => ({
        ...(ok ? paint(answer) : model),
        checkOff: false,
        result: ok ? ({ kind: 'ok', err: '', ok: '1' } as const) : ({ kind: 'fail', err, ok: '0' } as const),
      }),
      Done: () => model,
    });
  },
  view: (h, model) => {
    const { shown } = h.props;
    const { t } = translator(h.reads.lang);
    const { state, typed, result } = model;
    return pane(
      h,
      'tg',
      shown,
      h.div.class('sec', 'dirs', 'tg').children(
        h.div.class('cap', 'tkc').children(t('dialogs.tgToken', 'Bot token')),
        h.div.class('stepper').children(
          h.input
            .class('dir', 'tkey')
            .attrs({
              'data-testid': TESTID.settingsTgToken,
              type: 'password',
              spellcheck: 'false',
              autocomplete: 'off',
            })
            .value(typed['token'] ?? '')
            .on('input', ({ value }) => Msg.Typed({ field: 'token', text: value })),
          h.button
            .class('pick', 'tsv')
            .attr('data-testid', TESTID.settingsTgSave)
            .on('click', Msg.ClickedSave())
            .children(t('dialogs.apiSave', 'Save')),
          h.button
            .class('pick', 'tdel')
            .attrs({ 'data-testid': TESTID.settingsTgDelete, hidden: state?.has ? undefined : '' })
            .on('click', Msg.ClickedDelete())
            .children(t('dialogs.apiDelete', 'Delete')),
        ),
        h.div
          .class('dirh', 'tst')
          .attr('data-testid', TESTID.settingsTgStatus)
          .children(
            state
              ? state.has
                ? t('dialogs.tgSaved', 'Token saved encrypted: {m}', { m: state.masked })
                : t('dialogs.tgNone', 'No token. It is stored encrypted: only your Windows user can decrypt it.')
              : '',
          ),
        h.div
          .class('dire', 'ter')
          .attrs({ 'data-testid': TESTID.settingsTgError, hidden: model.error ? undefined : '' })
          .children(model.error && errorSign(h), model.error),
        h.div
          .class('dirh', 'tkh')
          .children(
            t(
              'dialogs.tgTokenHint',
              'Your own bot: create it with @BotFather in Telegram and paste the token here. Kermach has no bot or group of its own.',
            ),
          ),
      ),
      h.div.class('sec', 'dirs').children(
        h.div.class('cap', 'tgc').children(t('dialogs.tgChat', 'Group')),
        h.div
          .class('dirh', 'tgv')
          .attr('data-testid', TESTID.settingsTgChat)
          .children(
            state
              ? state.chat
                ? t('dialogs.tgChatFound', '«{c}», owner {o}', { c: state.chat, o: state.owner || '?' })
                : t('dialogs.tgChatNone', 'not found')
              : '',
          ),
        h.div
          .class('stepper', 'tgcw')
          .attr('hidden', state?.code ? undefined : '')
          .children(
            h.span
              .class('hint', 'tgcode')
              .attr('data-testid', TESTID.settingsTgCode)
              .children(state?.code ? t('dialogs.tgCode', 'Code for the group: {c}', { c: state.code }) : ''),
            h.button
              .class('pick', 'tgnew')
              .attr('data-testid', TESTID.settingsTgNewCode)
              .on('click', Msg.ClickedNewCode())
              .children(t('dialogs.tgNewCode', 'New code')),
          ),
        h.div
          .class('dirh', 'tgh')
          .children(
            t(
              'dialogs.tgChatHint',
              'Add the bot to your group and post there a mention of the bot and the code above, for example «@your_bot 123456», then press «Check». Whoever sends the code becomes the owner: answers are accepted only from that account and only as a reply to a message about a card. Private messages to the bot and messages without the code do not set the owner. After the token is saved again the code changes — send the new code to the group.',
            ),
          ),
        h.div
          .class('dirh', 'tgrh')
          .children(
            t(
              'dialogs.tgReplyHint',
              "To answer a card question from Telegram, press «Reply» on the bot's message. The bot does not see an ordinary message in the group.",
            ),
          ),
        h.div
          .class('dire', 'tgcc')
          .attr('hidden', state?.code && state.codeChanged ? undefined : '')
          .attr('data-testid', TESTID.settingsTgCodeChanged)
          .children(
            state?.code && state.codeChanged && errorSign(h),
            state?.code && state.codeChanged
              ? t(
                  'dialogs.tgCodeChanged',
                  'The code has changed: the previous code in the group no longer works. New code: {c}. Post it in the group (you can edit your earlier message) and press «Check».',
                  { c: state.code },
                )
              : '',
          ),
      ),
      h.div.class('sec').children(
        h.div
          .class('cap', 'tdc')
          .children(t('dialogs.tgDup', 'Minutes without an answer in Kermach before the message goes to Telegram')),
        h.div.class('stepper').children(
          h.input
            .class('num', 'tdup')
            .attrs({ 'data-testid': TESTID.settingsTgMinutes, type: 'number', min: '1', step: '1' })
            .value(typed['dup'] ?? state?.dupMin ?? '')
            .on('input', ({ value }) => Msg.Typed({ field: 'dup', text: value }))
            .on('change', ({ value }) => Msg.ChangedMinutes({ text: value }))
            .on('focus', Msg.Focused({ field: 'dup' }))
            .on('blur', onLeave(Msg.Left({ field: 'dup' }))),
          h.span.class('hint', 'tdh').children(t('dialogs.poUmolchaniyu', 'default {v}', { v: 15 })),
        ),
      ),
      h.div.class('sec', 'dirs').children(
        h.div.class('stepper').children(
          h.button
            .class('pick', 'tchk')
            .attr('data-testid', TESTID.settingsTgCheck)
            .disabled(model.checkOff)
            .on('click', Msg.ClickedCheck())
            .children(t('dialogs.apiCheck', 'Check')),
          h.span
            .class('hint', 'tres')
            .attrs({ 'data-testid': TESTID.settingsTgResult, 'data-ok': result.ok || undefined })
            .children(
              result.kind === 'checking'
                ? t('dialogs.tgChecking', 'Checking: looking for the group and sending a test message…')
                : result.kind === 'ok'
                  ? t('dialogs.tgOk', 'Test message sent to the group')
                  : result.kind === 'fail'
                    ? t('dialogs.tgFail', 'Failed: {err}', { err: result.err })
                    : '',
            ),
        ),
      ),
    );
  },
});

export const TelegramSection = TelegramView.pipe(Component.provide(Layer.mergeAll(TelegramOp.layer)));
