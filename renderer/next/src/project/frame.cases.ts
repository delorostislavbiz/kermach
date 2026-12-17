// The states of the project window as `Case`s (docs/renderer-design.md §8.3): the workbench shows them at
// /__workbench/<Component>/<key>, and a test can mount the same ones.
import { Case } from 'effect/ui/testing';
import { ProjectFrame } from './frame.ts';

export const ProjectFrameCases = Case.make(ProjectFrame, { empty: { props: {} } });
