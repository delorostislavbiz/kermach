// "Settings", the section "API credits" (docs/renderer-inventory.md S22, t1356, t1357, t1521): the key of the Anthropic API,
// or a command that prints it, a check, the limit of one run, the default model, and the credit grants. From
// renderer/dialogs.js `settings`, the lines 1332–1414.
// - The key goes to main and is kept encrypted; the window sees only `masked` ("••••abcd"). A text that is typed is in the
//   model until main has taken it; then the field is empty and the model holds nothing of it. It is never in a log line.
//   An answer of main with an error leaves the field as it is.
// - A field that has the cursor is not drawn anew from main's answer (dialogs.js `akPaint`, `gnPaint`): what stands there stays.
//   `focus` is the field the cursor is in, also while the whole window is left (section.ts `onLeave`).
// - The grants are the plugin credits' own: `plugin.call('credits', 'credits:grants', op, arg)`. The fields under them are
//   filled with the suggestion of main (the same amount, a month later) unless the amount has the cursor.
// - Enter in a field does not save: the frame of the window takes it first (surface.ts), as in the legacy window, where the
//   keydown of the field never runs.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { ApiKeyCheck, ApiKeyGet, ApiKeySave, CreditGrants } from '../../adapter/settings.ts';
import { Lang, translator } from '../i18n.ts';
import { Select } from '../select.ts';
import { errorSign } from '../sign.ts';
import { TESTID } from '../testids.ts';
import { SectionProps, onLeave, pane, saidOf, whyOf } from './section.ts';

/** The state of the key as main answers it. */
const KeyState = Schema.Struct({
  has: Schema.Boolean,
  mode: Schema.String,
  masked: Schema.String,
  cmd: Schema.String,
  budget: Schema.String,
  model: Schema.String,
});
type KeyState = typeof KeyState.Type;
const Grant = Schema.Struct({
  amount: Schema.String,
  from: Schema.String,
  expires: Schema.String,
  left: Schema.Finite,
});
const Result = Schema.Struct({
  kind: Schema.Literals(['none', 'checking', 'ok', 'fail']),
  err: Schema.String,
  /** `data-ok` of the line: it stays when the line is emptied (dialogs.js:1361). */
  ok: Schema.Literals(['', '0', '1']),
});

const object = (answer: unknown): Record<string, unknown> | null =>
  typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : null;
/** The state of the key of an answer of main; null for an answer that is none. */
export const keyOf = (answer: unknown): KeyState | null => {
  const r = object(answer);
  return r
    ? {
        has: !!r['has'],
        mode: String(r['mode'] ?? ''),
        masked: String(r['masked'] ?? ''),
        cmd: String(r['cmd'] ?? ''),
        budget: String(r['budget']),
        model: String(r['model'] ?? ''),
      }
    : null;
};
/** The grants of an answer of the plugin, and what it suggests for the next one; null for an answer that is none. */
export const grantsOf = (
  answer: unknown,
): {
  grants: readonly (typeof Grant.Type)[];
  suggest: { amount: string; from: string; expires: string } | null;
} | null => {
  const r = object(answer);
  if (!r) return null;
  const list = Array.isArray(r['grants']) ? (r['grants'] as Record<string, unknown>[]) : [];
  const s = object(r['suggest']);
  return {
    grants: list.map((g) => ({
      amount: String(g['amount']),
      from: String(g['from'] || ''),
      expires: String(g['expires']),
      left: Math.round(Number(g['left']) * 100) / 100,
    })),
    suggest: s ? { amount: String(s['amount']), from: String(s['from'] || ''), expires: String(s['expires']) } : null,
  };
};

/** The models of the list: '' is the one of a regular tab. */
const MODELS = ['', 'haiku', 'sonnet', 'opus'] as const;

const Msg = UiSchema.TaggedEnum({
  /** The text of a field as it is typed (`key`, `cmd`, `bud`, `gam`, `gfr`, `gex`), and the cursor in and out of it. */
  Typed: { field: Schema.String, text: Schema.String },
  Focused: { field: Schema.String },
  Left: { field: Schema.String },
  /** main answered a read of the key, or a write: the second empties the key and the line of the check. */
  Got: { answer: Schema.Unknown },
  Saved: { answer: Schema.Unknown },
  Failed: { text: Schema.NullOr(Schema.String) },
  ClickedSaveKey: {},
  ClickedSaveCmd: {},
  ClickedDelete: {},
  ChangedBudget: { text: Schema.String },
  ChangedModel: { value: Schema.String },
  ClickedCheck: {},
  Checked: { ok: Schema.Boolean, err: Schema.String },
  GrantsCame: { answer: Schema.Unknown },
  GrantsFailed: { text: Schema.NullOr(Schema.String) },
  ClickedAdd: {},
  ClickedRemove: { expires: Schema.String },
  Done: {},
});

const save = (patch: Record<string, unknown>) =>
  ApiKeySave.make({ patch }).pipe(
    Command.match({ onSuccess: (answer) => Msg.Saved({ answer }), onFailure: (e) => Msg.Failed({ text: saidOf(e) }) }),
  );
const grants = (op: string, arg: unknown) =>
  CreditGrants.make({ op, arg }).pipe(
    Command.match({
      onSuccess: (answer) => Msg.GrantsCame({ answer }),
      onFailure: (e) => Msg.GrantsFailed({ text: saidOf(e) }),
    }),
  );

const CreditsView = Html.component({
  name: 'SettingsCredits',
  props: SectionProps,
  model: Schema.Struct({
    /** null until main answers. */
    state: Schema.NullOr(KeyState),
    error: Schema.String,
    /** The fields as they are typed; a field not here shows what main said. */
    typed: Schema.Record(Schema.String, Schema.String),
    /** The field the cursor is in, '' none. */
    focus: Schema.String,
    result: Result,
    /** "Check" is off: no key, or a check is under way. */
    checkOff: Schema.Boolean,
    grants: Schema.Array(Grant),
    /** The list of grants was drawn at least once: before it, no "No grants". */
    listed: Schema.Boolean,
    grantError: Schema.String,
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
      grants: [],
      listed: false,
      grantError: '',
    }).run(
      ApiKeyGet.make().pipe(Command.match({ onSuccess: (answer) => Msg.Got({ answer }), onFailure: () => Msg.Done() })),
      grants('list', undefined),
    ),
  update: ($, message) => {
    const { model } = $;
    const { typed } = model;
    /** What a field shows: its typed text, else main's. */
    const shown = (field: 'cmd' | 'bud') =>
      typed[field] ?? (field === 'cmd' ? model.state?.cmd : model.state?.budget) ?? '';
    /** A field with the cursor keeps what it shows; the others show main's answer. */
    const repaint = (fields: Record<string, string | undefined>) => {
      const next = { ...typed };
      for (const [field, was] of Object.entries(fields)) {
        if (model.focus === field) next[field] = typed[field] ?? was ?? '';
        else delete next[field];
      }
      return next;
    };
    const paint = (answer: unknown) => {
      const s = keyOf(answer);
      return s
        ? { ...model, state: s, error: '', typed: repaint({ cmd: shown('cmd'), bud: shown('bud') }), checkOff: !s.has }
        : { ...model, error: '' };
    };
    return Msg.match(message, {
      Typed: ({ field, text }) => ({ ...model, typed: { ...typed, [field]: text } }),
      Focused: ({ field }) => ({ ...model, focus: field }),
      Left: ({ field }) => (model.focus === field ? { ...model, focus: '' } : model),
      Got: ({ answer }) => paint(answer),
      Saved: ({ answer }) => {
        const painted = paint(answer);
        const state = keyOf(answer);
        // An answer that is none is not an error: the key stays in the field, as in the legacy window it does for `{ error }`.
        if (!state) return painted;
        const { key: _key, ...rest } = painted.typed;
        return { ...painted, typed: rest, result: { ...model.result, kind: 'none' as const, err: '' } };
      },
      Failed: ({ text }) => (text === null ? model : { ...model, error: text }),
      ClickedSaveKey: () => ((typed['key'] ?? '').trim() ? $.run(save({ key: typed['key'] })) : model),
      ClickedSaveCmd: () => $.run(save({ cmd: shown('cmd') })),
      ClickedDelete: () => $.run(save({ clear: true })),
      ChangedBudget: ({ text }) => $.run(save({ budget: Number(text) })),
      ChangedModel: ({ value }) => $.run(save({ model: value })),
      ClickedCheck: () =>
        $.evolve({ checkOff: true, result: { ...model.result, kind: 'checking' as const, err: '' } }).run(
          ApiKeyCheck.make().pipe(
            Command.match({
              onSuccess: (r) => Msg.Checked({ ok: r.ok === true, err: String(r.error || '?') }),
              onFailure: (e) => Msg.Checked({ ok: false, err: whyOf(e) || '?' }),
            }),
          ),
        ),
      Checked: ({ ok, err }) => ({
        ...model,
        checkOff: false,
        result: ok ? ({ kind: 'ok', err: '', ok: '1' } as const) : ({ kind: 'fail', err, ok: '0' } as const),
      }),
      GrantsCame: ({ answer }) => {
        const g = grantsOf(answer);
        if (!g) return { ...model, grantError: '' };
        const base = { ...model, grantError: '', grants: g.grants, listed: true };
        // The suggestion fills the three fields, unless the amount has the cursor.
        return g.suggest && model.focus !== 'gam'
          ? { ...base, typed: { ...typed, gam: g.suggest.amount, gfr: g.suggest.from, gex: g.suggest.expires } }
          : base;
      },
      GrantsFailed: ({ text }) => (text === null ? model : { ...model, grantError: text }),
      ClickedAdd: () =>
        $.run(
          grants('add', { amount: typed['gam'] ?? '', from: typed['gfr'] || undefined, expires: typed['gex'] ?? '' }),
        ),
      ClickedRemove: ({ expires }) => $.run(grants('remove', expires)),
      Done: () => model,
    });
  },
  view: (h, model) => {
    const { shown } = h.props;
    const { t } = translator(h.reads.lang);
    const { state, typed, result } = model;
    const text = (field: string, was: string) => typed[field] ?? was;
    const line =
      state?.mode === 'key'
        ? t('dialogs.apiSaved', 'Key saved encrypted: {m}', { m: state.masked })
        : state?.mode === 'cmd'
          ? t('dialogs.apiByCmd', 'The key comes from the command below')
          : state
            ? t('dialogs.apiNone', 'No key. The key is stored encrypted: only your Windows user can decrypt it.')
            : '';
    return pane(
      h,
      'api',
      shown,
      h.div.class('sec', 'dirs', 'api').children(
        h.div.class('cap', 'akc').children(t('dialogs.apiKey', 'Anthropic API key')),
        h.div.class('stepper').children(
          h.input
            .class('dir', 'akey')
            .attrs({ 'data-testid': TESTID.settingsApiKey, type: 'password', spellcheck: 'false', autocomplete: 'off' })
            .value(text('key', ''))
            .on('input', ({ value }) => Msg.Typed({ field: 'key', text: value })),
          h.button
            .class('pick', 'asv')
            .attr('data-testid', TESTID.settingsApiSave)
            .on('click', Msg.ClickedSaveKey())
            .children(t('dialogs.apiSave', 'Save')),
          h.button
            .class('pick', 'adel')
            .attrs({ 'data-testid': TESTID.settingsApiDelete, hidden: state?.has ? undefined : '' })
            .on('click', Msg.ClickedDelete())
            .children(t('dialogs.apiDelete', 'Delete')),
        ),
        h.div.class('dirh', 'ast').attr('data-testid', TESTID.settingsApiStatus).children(line),
        h.div
          .class('dire', 'aer')
          .attrs({ 'data-testid': TESTID.settingsApiError, hidden: model.error ? undefined : '' })
          .children(model.error && errorSign(h), model.error),
        h.div.class('dirs-gap'),
        h.div.class('cap', 'acc').children(t('dialogs.apiCmd', 'Or a command that prints the key')),
        h.div.class('stepper').children(
          h.input
            .class('dir', 'acmd')
            .attrs({ 'data-testid': TESTID.settingsApiCmd, type: 'text', spellcheck: 'false' })
            .value(text('cmd', state?.cmd ?? ''))
            .on('input', ({ value }) => Msg.Typed({ field: 'cmd', text: value }))
            .on('focus', Msg.Focused({ field: 'cmd' }))
            .on('blur', onLeave(Msg.Left({ field: 'cmd' }))),
          h.button
            .class('pick', 'acs')
            .attr('data-testid', TESTID.settingsApiCmdSave)
            .on('click', Msg.ClickedSaveCmd())
            .children(t('dialogs.apiSave', 'Save')),
        ),
        h.div
          .class('dirh', 'ach')
          .children(
            t(
              'dialogs.apiCmdHint',
              'For a password manager: Claude runs it itself and takes the key from its output. Kermach does not store the key.',
            ),
          ),
      ),
      h.div.class('sec', 'dirs').children(
        h.div.class('stepper').children(
          h.button
            .class('pick', 'achk')
            .attr('data-testid', TESTID.settingsApiCheck)
            .disabled(model.checkOff)
            .on('click', Msg.ClickedCheck())
            .children(t('dialogs.apiCheck', 'Check')),
          h.span
            .class('hint', 'ares')
            .attrs({ 'data-testid': TESTID.settingsApiResult, 'data-ok': result.ok || undefined })
            .children(
              result.kind === 'checking'
                ? t('dialogs.apiChecking', 'Checking: a short request to Haiku…')
                : result.kind === 'ok'
                  ? t('dialogs.apiOk', 'The key works')
                  : result.kind === 'fail'
                    ? t('dialogs.apiFail', 'The key does not work: {err}', { err: result.err })
                    : '',
            ),
        ),
      ),
      h.div.class('sec').children(
        h.div.class('cap', 'abc').children(t('dialogs.apiBudget', 'Limit per run, $')),
        h.div.class('stepper').children(
          h.input
            .class('num', 'abud')
            .attrs({ 'data-testid': TESTID.settingsApiBudget, type: 'number', min: '0.01', step: '0.5' })
            .value(text('bud', state?.budget ?? ''))
            .on('input', ({ value }) => Msg.Typed({ field: 'bud', text: value }))
            .on('change', ({ value }) => Msg.ChangedBudget({ text: value }))
            .on('focus', Msg.Focused({ field: 'bud' }))
            .on('blur', onLeave(Msg.Left({ field: 'bud' }))),
          h.span.class('hint', 'abh').children(t('dialogs.poUmolchaniyu', 'default {v}', { v: 5 })),
        ),
      ),
      h.div.class('sec', 'thm').children(
        h.div.class('stepper').children(
          h.span
            .class('cap', 'amc')
            .attr('style', 'flex:none;margin:0')
            .children(t('dialogs.apiModel', 'Default model')),
          Select(h, {
            props: {
              value: state?.model ?? '',
              items: MODELS.map((m) => ({
                value: m,
                label: m ? m[0]!.toUpperCase() + m.slice(1) : t('dialogs.apiModelDef', 'Same as a regular tab'),
              })),
              label: t('dialogs.apiModel', 'Default model'),
              kind: 'amod',
              testid: TESTID.settingsApiModel,
            },
            onEmit: { Changed: ({ value }) => Msg.ChangedModel({ value }) },
          }),
        ),
      ),
      h.div.class('sec', 'dirs', 'grn').children(
        h.div.class('cap', 'gnc').children(t('dialogs.grants', 'Credit grants')),
        h.div.class('list', 'glist').children(
          ...model.grants.map((g, i) =>
            h.div
              .key(`${i}:${g.expires}`)
              .class('row')
              .attrs({ 'data-testid': TESTID.settingsGrantRow, 'data-id': g.expires })
              .children(
                h.span.class('sub').children(
                  t('dialogs.grantRow', '${a} · {f} → {e} · ${l} left', {
                    a: g.amount,
                    f: g.from || '…',
                    e: g.expires,
                    l: g.left,
                  }),
                ),
                h.button
                  .class('pick')
                  .attrs({ 'data-testid': TESTID.settingsGrantDelete, 'data-id': g.expires })
                  .on('click', Msg.ClickedRemove({ expires: g.expires }))
                  .children(t('dialogs.apiDelete', 'Delete')),
              ),
          ),
          model.listed &&
            model.grants.length === 0 &&
            h.span.class('sub').children(t('dialogs.grantNone', 'No grants')),
        ),
        h.div.class('stepper').children(
          h.input
            .class('num', 'gam')
            .attrs({ 'data-testid': TESTID.settingsGrantAmount, type: 'number', min: '0.01', step: '1' })
            .value(text('gam', ''))
            .on('input', ({ value }) => Msg.Typed({ field: 'gam', text: value }))
            .on('focus', Msg.Focused({ field: 'gam' }))
            .on('blur', onLeave(Msg.Left({ field: 'gam' }))),
          h.input
            .class('dir', 'gfr')
            .attrs({ 'data-testid': TESTID.settingsGrantFrom, type: 'date' })
            .value(text('gfr', ''))
            .on('input', ({ value }) => Msg.Typed({ field: 'gfr', text: value })),
          h.input
            .class('dir', 'gex')
            .attrs({ 'data-testid': TESTID.settingsGrantExpires, type: 'date' })
            .value(text('gex', ''))
            .on('input', ({ value }) => Msg.Typed({ field: 'gex', text: value })),
          h.button
            .class('pick', 'gadd')
            .attr('data-testid', TESTID.settingsGrantAdd)
            .on('click', Msg.ClickedAdd())
            .children(t('dialogs.grantAdd', 'Add')),
        ),
        h.div
          .class('dirh', 'gh')
          .children(
            t(
              'dialogs.grantHint',
              'Amount, start date and expiry date. The fields are pre-filled with the next grant: the same amount, a month later. The grant that expires first is spent first.',
            ),
          ),
        h.div
          .class('dire', 'ger')
          .attrs({ 'data-testid': TESTID.settingsGrantError, hidden: model.grantError ? undefined : '' })
          .children(model.grantError && errorSign(h), model.grantError),
      ),
    );
  },
});

export const CreditsSection = CreditsView.pipe(
  Component.provide(Layer.mergeAll(ApiKeyGet.layer, ApiKeySave.layer, ApiKeyCheck.layer, CreditGrants.layer)),
);
