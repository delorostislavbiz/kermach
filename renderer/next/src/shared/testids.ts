// The testids of the new pages (docs/renderer-design.md §7.1): the only place they are written. A component takes its
// testid from here; the second driver (test/transcripts/next/) and the window checks find the elements by them.
// The form: `<area>.<thing>`, lowercase, dot-separated. The id of a list element is its own attribute (`data-id`,
// `data-sid`, `data-gid`, `data-plugin`), never a part of the testid.
// An entry comes with the component that renders it: test/unit/renderer-testids.test.mts refuses one that nothing renders,
// but for those its list AWAITING names with the request that renders them (the project window of S7).

export const TESTID = {
  /** The roots of the two pages (frame.ts). */
  projectsRoot: 'projects.root',
  projectRoot: 'project.root',
  /** The terminal of a tab, with its data-sid: main looks for it before `term:show` (project/frame.ts). */
  projectPane: 'project.pane',
  /**
   * The project window, for the steps of project-three-tabs, agents and crooked-ipc (§7.2, §7.3). The legacy element each
   * one stands for is named; those no component renders yet are in test/unit/renderer-testids.test.mts AWAITING, with the
   * request of S7 that does. "+ New tab" at the top of the left panel (#newTab) and the window's "×" (#close).
   */
  projectNewTab: 'project.new-tab',
  projectClose: 'project.close',
  /** A tab of the strip (#tabs .tab), a row of the list on the left (#list > [data-sid]), both with data-sid; a tab's "×" ([data-close]). */
  projectTab: 'project.tab',
  projectRow: 'project.row',
  projectTabClose: 'project.tab-close',
  /** The "+" menu (#adds): it is there while it is open; its items Claude, Codex and Terminal (#addClaude, #addCodex, #addShell). */
  projectPlus: 'project.plus',
  projectPlusClaude: 'project.plus.claude',
  projectPlusCodex: 'project.plus.codex',
  projectPlusShell: 'project.plus.shell',
  /** "In background: N" after "Layout" (#bgBtn), and a tab of its list, with data-sid (#bgList button[data-sid]). */
  projectBg: 'project.bg',
  projectBgItem: 'project.bg.item',
  /** "Settings" at the foot of the left panel (#sideSet), for the steps of the session plugins. */
  projectSettings: 'project.settings',
  /** An item of the menu, with its `data-id` (menu.ts). */
  menuItem: 'menu.item',
  /** A dialog with the dimmed page under it: none of it is there when no dialog is open (modal.ts). */
  dialogRoot: 'dialog.root',
  /** The field for the name, in "Rename" and "Color, icon and name". */
  dialogField: 'dialog.field',
  /** The button that agrees: "Done", or the words of the question (confirm.ts). */
  dialogOk: 'dialog.ok',
  dialogCancel: 'dialog.cancel',
  /** The window "Settings" (settings/): a section in the list on the left, with its data-id; "Reset". */
  settingsSection: 'settings.section',
  settingsReset: 'settings.reset',
  /** "Appearance": the theme, a step of the zoom (data-id, per cent), the terminal's font, the frame (data-id, points). */
  settingsTheme: 'settings.theme',
  settingsZoom: 'settings.zoom',
  settingsFont: 'settings.font',
  settingsFontLess: 'settings.font-less',
  settingsFontMore: 'settings.font-more',
  settingsFrame: 'settings.frame',
  /** "General". A folder and its button "Choose…" have the key of the settings in data-id. */
  settingsSound: 'settings.sound',
  settingsNotify: 'settings.notify',
  settingsCopySelect: 'settings.copy-select',
  settingsSleep: 'settings.sleep',
  settingsSleepOff: 'settings.sleep-off',
  settingsFolder: 'settings.folder',
  settingsFolderPick: 'settings.folder-pick',
  settingsLang: 'settings.lang',
  /** "Plugins": the switch of a plugin, and that of the main part of a person's own one, with data-plugin. */
  settingsPluginSwitch: 'settings.plugin-switch',
  settingsPluginMain: 'settings.plugin-main',
  /** "Browser": a number of a view (data-id: mobile, tablet or the id of an own size; data-d: width or height), the name of an own
   * size, its "×", "Add". */
  settingsViewDim: 'settings.view-dim',
  settingsViewName: 'settings.view-name',
  settingsViewDelete: 'settings.view-delete',
  settingsViewAdd: 'settings.view-add',
  /** "Agents": the switch of a row and its "Manage…" (data-id: the agent), "Add an agent…", the line of the Codex hook and its button. */
  settingsAgentSwitch: 'settings.agent-switch',
  settingsAgentManage: 'settings.agent-manage',
  settingsAgentConnect: 'settings.agent-connect',
  settingsCodexLine: 'settings.codex-line',
  settingsCodexRecheck: 'settings.codex-recheck',
  /** "API credits": the key, its "Save" and "Delete", the command and its "Save", "Check" and its result, the limit, the model; the
   * status line and the line of errors under the key. */
  settingsApiKey: 'settings.api-key',
  settingsApiSave: 'settings.api-save',
  settingsApiDelete: 'settings.api-delete',
  settingsApiStatus: 'settings.api-status',
  settingsApiError: 'settings.api-error',
  settingsApiCmd: 'settings.api-cmd',
  settingsApiCmdSave: 'settings.api-cmd-save',
  settingsApiCheck: 'settings.api-check',
  settingsApiResult: 'settings.api-result',
  settingsApiBudget: 'settings.api-budget',
  settingsApiModel: 'settings.api-model',
  /** The credit grants: a row of the list (data-id: the day it expires) and its "Delete", the three fields, "Add", the line of errors. */
  settingsGrantRow: 'settings.grant-row',
  settingsGrantDelete: 'settings.grant-delete',
  settingsGrantAmount: 'settings.grant-amount',
  settingsGrantFrom: 'settings.grant-from',
  settingsGrantExpires: 'settings.grant-expires',
  settingsGrantAdd: 'settings.grant-add',
  settingsGrantError: 'settings.grant-error',
  /** "Telegram": the token, "Save", "Delete", the status and error lines, the group, the code and "New code", the minutes, "Check" and its result. */
  settingsTgToken: 'settings.tg-token',
  settingsTgSave: 'settings.tg-save',
  settingsTgDelete: 'settings.tg-delete',
  settingsTgStatus: 'settings.tg-status',
  settingsTgError: 'settings.tg-error',
  settingsTgChat: 'settings.tg-chat',
  settingsTgCode: 'settings.tg-code',
  settingsTgCodeChanged: 'settings.tg-code-changed',
  settingsTgNewCode: 'settings.tg-new-code',
  settingsTgMinutes: 'settings.tg-minutes',
  settingsTgCheck: 'settings.tg-check',
  settingsTgResult: 'settings.tg-result',
  /** The bottom of the window: the version, "Check for updates", the line of the update and its bar and five buttons, "Stop all" and its line. */
  settingsVersion: 'settings.version',
  settingsUpdateCheck: 'settings.update-check',
  settingsUpdateNote: 'settings.update-note',
  settingsUpdateBar: 'settings.update-bar',
  settingsUpdatePage: 'settings.update-page',
  settingsUpdateGet: 'settings.update-get',
  settingsUpdateStop: 'settings.update-stop',
  settingsUpdateNo: 'settings.update-no',
  settingsUpdateYes: 'settings.update-yes',
  settingsStopAll: 'settings.stop-all',
  settingsStopNote: 'settings.stop-note',
  /** The window of the agents: a row of the catalogue (data-id), its "Copy" and its "Agent's page". */
  agentsRow: 'agents.row',
  agentsCopy: 'agents.copy',
  agentsPage: 'agents.page',
  /** The projects window (projects/): its buttons, the line of counts, the notice, the list. */
  projectsMinimize: 'projects.minimize',
  projectsMaximize: 'projects.maximize',
  projectsClose: 'projects.close',
  /** The header: the section of this window, the other sections, the menu of those that do not fit, "Stop all". */
  projectsSection: 'projects.section',
  projectsDashboard: 'projects.dashboard',
  projectsTasks: 'projects.tasks',
  projectsAutomations: 'projects.automations',
  projectsSettings: 'projects.settings',
  projectsMore: 'projects.more',
  projectsStopAll: 'projects.stop-all',
  /** "+ Project" of the looks Kermach and Termius Dark, and the two buttons of the themes that went (D-090). */
  projectsAddMenu: 'projects.add-menu',
  projectsNewProject: 'projects.new-project',
  projectsAdd: 'projects.add',
  /** The dialog "New project": a variant, with data-i; the name, the folder and its button, the history. */
  projectsNewPreset: 'projects.new-preset',
  projectsNewName: 'projects.new-name',
  projectsNewFolder: 'projects.new-folder',
  projectsNewPick: 'projects.new-pick',
  projectsNewGit: 'projects.new-git',
  /** The column of the sections: a row with its data-sec, the button "⋯" of a group, the button that opens the column in a narrow
   * window, the phrase of an empty section and its button "All projects". */
  projectsSide: 'projects.side',
  projectsSideItem: 'projects.side-item',
  projectsSideMore: 'projects.side-more',
  projectsSideOpen: 'projects.side-open',
  projectsSideEmpty: 'projects.side-empty',
  projectsSideAll: 'projects.side-all',
  /** "New group" and "Collapse unpinned". */
  projectsNewGroup: 'projects.new-group',
  projectsFold: 'projects.fold',
  projectsTotal: 'projects.total',
  projectsAgents: 'projects.agents',
  projectsNeed: 'projects.need',
  projectsViewList: 'projects.view-list',
  projectsViewTiles: 'projects.view-tiles',
  projectsError: 'projects.error',
  projectsErrorClose: 'projects.error-close',
  projectsList: 'projects.list',
  /** The heading of a block, with data-key: the group's id or _none. */
  projectsGroup: 'projects.group',
  /** A project, with data-id: a row of the table, an older row or a tile. */
  projectsRow: 'projects.row',
  projectsEmpty: 'projects.empty',
  projectsEmptyAdd: 'projects.empty-add',
  projectsEmptyOrca: 'projects.empty-orca',
  /** The search field of the projects window, the hint of its key, and what stands for an empty search. */
  projectsSearch: 'projects.search',
  projectsSearchKbd: 'projects.search-kbd',
  projectsNothing: 'projects.nothing',
  projectsNothingClear: 'projects.nothing-clear',
} as const;

export type TestId = (typeof TESTID)[keyof typeof TESTID];
