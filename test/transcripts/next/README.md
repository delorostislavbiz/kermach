# The twins: the sessions on the new pages

`<session>.cjs` here is the twin of `../sessions/<session>.cjs` for the second driver (`docs/renderer-design.md` §7.2).
Every `.cjs` in this folder is a twin, so helpers live in `../drive.cjs`. The twins are `start`, `settings` and `projects-window`; the
list of sessions is §7.3 of the design.

- The name, the fixture (the session's own function), the launches, the steps and their times are the session's. Only the
  `run` of a step differs. `../next-pages.cjs` `twinProblems` checks it before a run and in the unit tests.
- A step finds the page's elements by testid, from `renderer/next/src/shared/testids.ts`: `h.next.click(w, 'projects.add')`.
  A project window that a step opens is still the legacy page: there the helpers without `next` are used.
- A difference of the new pages only is an entry of `../divergences.json` with `"pages": "next"`.
- The new page reads the Russian dictionary (D-037), so the entry of each twin holds all of `plugins/translate/ru.json`. Who adds or
  changes a text there writes it into every entry of D-037, at the same place
  (the entry of `settings` names its `steps`, so one dictionary serves them all); `transcripts-second-driver.test.mts` names the key.

```
node test/transcripts/replay.cjs --pages=projects:next,project:legacy [--session start]
```

Without `--session` it runs every twin. `--pages=next` is refused until S7: the new project page is an empty frame.
