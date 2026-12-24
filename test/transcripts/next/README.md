# The twins: the sessions on the new pages

`<session>.cjs` here is the twin of `../sessions/<session>.cjs` for the second driver (`docs/renderer-design.md` §7.2).
Every `.cjs` in this folder is a twin, so helpers live in `../drive.cjs`. The twins are `start`, `settings`,
`projects-window`, `project-three-tabs`, `crooked-ipc`, `agents`, `plugins` and `schedule`: one for each session of §7.3 of the design.

- The name, the fixture (the session's own function), the launches, the steps and their times are the session's. Only the
  `run` of a step differs. `../next-pages.cjs` `twinProblems` checks it before a run and in the unit tests.
- A step finds the page's elements by testid, from `renderer/next/src/shared/testids.ts`: `h.next.click(w, 'projects.add')`.
- A twin says the value of `--pages` it runs with in its `pages`. Without one it is `projects:next,project:legacy`: a project
  window that a step opens is the legacy page, and there the helpers without `next` are used. `project-three-tabs`, `crooked-ipc`, `agents`, `plugins`
  and `schedule` run with both new pages, `projects:next,project:next`. CI has a step for each value (`../groups.cjs`).
- A difference of the new pages only is an entry of `../divergences.json` with `"pages": "next"`.
- The new page reads the Russian dictionary (D-037). The entry of each twin names the file, `{ "$file": "plugins/translate/ru.json" }`,
  and the answer is compared with all of it. Who adds or changes a text there has nothing to write into D-037.

```
node test/transcripts/replay.cjs --pages=projects:next,project:legacy [--session start]
node test/transcripts/replay.cjs --pages=projects:next,project:next [--session project-three-tabs]
```

Without `--session` it runs every twin of those pages. A twin named with other pages than its own is refused.
