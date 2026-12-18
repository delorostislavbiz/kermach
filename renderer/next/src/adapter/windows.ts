// The commands of the window itself (the group `windows` of the contract): its own buttons, on Windows and Linux. On macOS
// the buttons are the system's. Each is sent without an answer.
import { UiRpc } from 'effect/ui';
import { WindowsClient, WindowsUi } from './clients.ts';

const windows = { group: WindowsUi, client: WindowsClient } as const;

export class WindowMinimize extends UiRpc.CommandService<WindowMinimize>()('kermach/WindowMinimize', {
  ...windows,
  tag: 'win:min',
}) {}
/** Maximizes the window, or gives it its size back. */
export class WindowMaximize extends UiRpc.CommandService<WindowMaximize>()('kermach/WindowMaximize', {
  ...windows,
  tag: 'win:max',
}) {}
export class WindowClose extends UiRpc.CommandService<WindowClose>()('kermach/WindowClose', {
  ...windows,
  tag: 'win:close',
}) {}

/** The window's icon for the taskbar and Alt-Tab: a PNG data URL (project/header.ts). */
export class WindowIcon extends UiRpc.CommandService<WindowIcon>()('kermach/WindowIcon', {
  ...windows,
  tag: 'win:icon',
}) {}

/** Opens the projects window, or shows it: the button "Projects" of the project window. */
export class ProjectsWindow extends UiRpc.CommandService<ProjectsWindow>()('kermach/ProjectsWindow', {
  ...windows,
  tag: 'projects:window',
}) {}
