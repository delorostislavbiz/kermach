// The state of the frame of the project page as a `Case` (docs/renderer-design.md §8.3): the workbench shows it at
// /__workbench/<Component>/<key>, and a test can mount the same one. The cases of the projects page are in projects/.
import { Case } from 'effect/ui/testing';
import { ProjectFrame } from './frame.ts';

export const ProjectFrameCases = Case.make(ProjectFrame, { empty: { props: {} } });
