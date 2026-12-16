// The list without a project, the first run (docs/renderer-inventory.md W14, t1266): what a project is, "Add folder", where
// the guide is. Orca's projects are moved only when the person asks (t1206), and only if Orca is there.
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { TESTID } from '../shared/testids.ts';

export const firstRun = <M>(
  h: Html.H<M>,
  { t }: Translator,
  act: { readonly add: View.Handler<M, any>; readonly orca: View.Handler<M, any> | null },
) =>
  h.div
    .id('empty')
    .class('first')
    .attr('data-testid', TESTID.projectsEmpty)
    .children(
      h.div.class('epic'),
      h.div.class('ask').children(t('projects.firstTitle', 'No projects yet')),
      h.p(
        t(
          'projects.firstWhat',
          'A project is a folder on disk. In its window, terminals and agents (Claude Code, Codex) work in that folder, and tabs are kept until next time.',
        ),
      ),
      h.div
        .class('btns')
        .children(
          h.button
            .id('emptyAdd')
            .class('bbtn')
            .attr('data-testid', TESTID.projectsEmptyAdd)
            .on('click', act.add)
            .children(t('projects.dobavitPapku', 'Add folder')),
          act.orca !== null &&
            h.button
              .id('emptyOrca')
              .class('bbtn')
              .attr('data-testid', TESTID.projectsEmptyOrca)
              .on('click', act.orca)
              .children(t('projects.orcaImport', 'Move projects from Orca')),
        ),
      h.p
        .class('guide')
        .children(
          t(
            'projects.firstGuide',
            'More in the guide, chapter “Projects”. The guide is next to the Kermach installer.',
          ),
        ),
    );
