// The workbench entry of the project page (docs/plan-migration-05.md §2.10), beside the projects one (workbench.ts):
// served by `pnpm run workbench` at /workbench-project.html only, never built for the app. The page over the fake bridge
// (adapter/fake.ts) with the made-up tabs of the `threeTabs` Case: it never reads window.kermach, a data folder or a secret.
import { BrowserHost } from 'effect/ui/html';
import { Terminal } from '@xterm/xterm';
import { start } from './mount.ts';
import { ProjectFrame } from './project/frame.ts';
import { projectPage, THREE } from './project/frame.cases.ts';
import './workbench-setup.ts';

// As on the project page (project.ts): the class of the terminals is a name of the window.
Object.assign(window, { Terminal });

start(
  'Project',
  (root, fallback) => BrowserHost.mountEffect(ProjectFrame, {}, root, { fallback }),
  projectPage(THREE).fake.layer,
);
