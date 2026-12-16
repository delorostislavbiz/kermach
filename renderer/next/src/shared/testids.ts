// The testids of the new pages (docs/renderer-design.md §7.1): the only place they are written. A component takes its
// testid from here; the second driver (test/transcripts/next/) and the window checks find the elements by them.
// The form: `<area>.<thing>`, lowercase, dot-separated. The id of a list element is its own attribute (`data-id`,
// `data-sid`, `data-gid`, `data-plugin`), never a part of the testid.
// An entry comes with the component that renders it: test/unit/renderer-testids.test.mts refuses one that nothing renders.

export const TESTID = {
  /** The roots of the two pages (frame.ts). */
  projectsRoot: 'projects.root',
  projectRoot: 'project.root',
  /** An item of the menu, with its `data-id` (menu.ts). */
  menuItem: 'menu.item',
  /** A dialog with the dimmed page under it: none of it is there when no dialog is open (modal.ts). */
  dialogRoot: 'dialog.root',
  /** The field for the name, in "Rename" and "Color, icon and name". */
  dialogField: 'dialog.field',
  /** The button that agrees: "Done", or the words of the question (confirm.ts). */
  dialogOk: 'dialog.ok',
  dialogCancel: 'dialog.cancel',
} as const;

export type TestId = (typeof TESTID)[keyof typeof TESTID];
