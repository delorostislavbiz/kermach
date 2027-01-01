// The line above the terminals while the folder of the project is not trusted (docs/divergence-register.md D-106): why
// nothing is started, and the button that asks the question, or main once more where an answer changes nothing.
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { TrustState } from '../adapter/trust.ts';
import type { Translator } from '../shared/i18n.ts';
import { TESTID } from '../shared/testids.ts';
import { trustReason } from '../shared/trust-words.ts';

export const trustBar = <M>(h: Html.H<M>, { t }: Translator, trust: TrustState, press: View.Handler<M, any>) => {
  const text = trustReason(t, trust);
  return h.div
    .key('trust')
    .id('trustBar')
    .attrs({ 'data-testid': TESTID.projectTrust, role: 'status' })
    .children(
      h.span.attr('title', text).children(text),
      h.button
        .class('k-btn')
        .attr('data-testid', TESTID.projectTrustAsk)
        .on('click', press)
        .children(trust.ask ? t('trust.yes', 'Trust') : t('trust.again', 'Check again')),
    );
};
