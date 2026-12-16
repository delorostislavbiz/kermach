// The states of the frame as `Case`s (docs/renderer-design.md §8.3): the workbench shows each at
// /__workbench/<Component>/<key>, and a test can mount the same one. The frame has one state in S4.
import { Case } from 'effect/ui/testing';
import { ProjectFrame, ProjectsFrame } from './frame.ts';

export const ProjectsFrameCases = Case.make(ProjectsFrame, { empty: { props: {} } });
export const ProjectFrameCases = Case.make(ProjectFrame, { empty: { props: {} } });
