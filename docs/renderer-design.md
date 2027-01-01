# Design note: Migration 05 (S2), the renderer

This is step S2 of `docs/plan-migration-05.md`. It is written from the code at `main` `3e13882` (the merge of #131), from
`docs/renderer-inventory.md`, and from the spike branch `m05/spike-csp-adapter` at `b376ed1` (read with `git show`, never
merged). The executor STOPS here for the owners' OK. The questions are in section 13.

The Effect sources were read at `main` of `effect` `f47205ca5c` and `tsgo` `ec086cd0` (the copy of `for-context` pulled on
15.12), then `effectcn` `d5a89ca` and `docs-effect` `be82ff0`. `docs-effect` mirrors `effect/ai-docs` and says
nothing the repository does not. Every API this note names was looked up at the tag `effect@4.2.1` (`97bb35b0d0`), the
version in the lockfile: section 10.

How to read it. "Section N" is a section of this note. "Plan §N" is `docs/plan-migration-05.md`, "answers §N" is
`docs/answers-05-outline.md`, "spike answers §N" is `docs/answers-05-spikes.md`, "spikes §N" is
`docs/migration-05-spikes.md`. A row id (S7, P38, X12, W9, H3, B1) is a row of the inventory. "Q3" is a question of
section 13. What was not checked in the code is in section 11.

**Since S10 the legacy pages are gone** (D-069, D-070). What this note says of them is how it was while both pages were there:
the choice of a page (section 4), the way back (3.4), the synchronous reads beside `settings:first` (section 2), the legacy
side of the checks (section 7), and the equality test of the copied CSS (8.2).

## Where this note departs from the plan

1. **The setting is not called `ui`.** `ui` is already the interface theme in `settings.json` (`main/settings.ts:83`,
   `:180`; `Settings.ui` in `contract/shapes.ts`). The setting is `pages`, with a value per window: in next the two
   windows got the new page at different steps (S5 and S8); in stable both flip in one release (S9). Section 4, Q1.
2. **The preload and `contract/bridge.ts` get new members** for the first read and the preferences. Plan §1 (3) lists
   `main/` parts and `contract/` parts, but not `main/preload.ts`. Without the members the adapter cannot call the new
   channels. Section 2.4, Q3.
3. **The attach needs a mark from main** to be exact on a redraw (Ctrl+Shift+R). The mark is one event in
   `main/terminals/dispatch.ts` and `contract/events.ts`, both outside the fence. Section 5, Q2.
4. **"The first window" of the A/B** is, on both pages, the later of `ready-to-show` and the page's first contentful
   paint in each start: the window is seen only from `ready-to-show`, its content only from that paint. The order of
   `ready-to-show` and `data-ready` is not the same on every computer: on the owners' desktop `data-ready` came first in
   every start, on a laptop (#251) `ready-to-show` came first in 11 of 13. Section 2.6; the owners changed Q4 on
   18.12.2026 (`docs/answers-05-pages-ab.md` §4), then the key became the paint (`docs/answers-05-s7.md` §5).
5. **The order of S5–S8 shifts** (section 9, Q9):
   - S5 also builds the shared layer, the Settings dialog among it (S13–S25), because the projects window has it;
   - S3's `ru.json` has to be on `main` before S5 makes the new projects page the default in channel `next`;
   - the plugin host's slots, page tabs and globals move from S8 into S7, because P8, P9, P12 and P28 read the plugins'
     rows;
   - the second driver also runs `start` and `settings` in S5, and `agents` in S7.
6. **The new projects window waits for the t1409 carry-over** (`legacyStorage.take()`), as the project window does. The
   spike did not. Section 4.3.
7. **The workbench also gets DevToolsVite's `workbench: { cases }` option,** so that it shows the `Case`s (plan §2.10
   lists only `overlay`, `hot` and `dispatch`). Section 8.3.
8. **The register goes on at D-033.** D-032 is the narrowed sender check (#129); the register on `origin/m05/s0` says
   "the next entry is D-033".

## 1. The tree and the services (plan §2.1–§2.3)

### 1.1 The tree

The plan's tree holds. This is what goes in each folder.

```
renderer/next/
  project.html, projects.html   the two pages: the production CSP in a <meta>, the links to the legacy CSS files (8.2)
  workbench.html                development only (8.3), never built
  vite.config.ts                the build of both pages
  vite.dev.config.ts            the workbench
  tsconfig.json                 strict, exactOptionalPropertyTypes; experimental and unstable warnings off (8.5)
  src/
    project.ts, projects.ts     the entries: the first read, the look and the dictionary, the import, then the mount (2.3)
    workbench.ts                the workbench entry, over the fake bridge
    adapter/
      bridge.ts                 the Bridge service: the only reader of window.kermach
      call.ts                   one call of a member: the promise as an Effect, the retry rule (1.5)
      errors.ts                 Denied, IpcError (1.6)
      lift.ts                   liftGroup and its type helpers (1.4)
      groups/<group>.ts         per contract group: the lifted group, its flat client, its Query and Command classes
      events.ts                 the EventHub: one listener per event channel (1.3)
      term-stream.ts            term:data split by sid, the inbox and the attach mark (section 5)
      prefs-import.ts           the one-time import from localStorage (3.3)
      raw.ts                    the unlifted calls the plugin host gives to plugins (6.1)
      fake.ts                   the fake bridge of the tests and the workbench
    shared/                     look, i18n, icons, states, keys.ts (inventory §7.1), menus.ts (§7.2), dialogs/,
                                moved.ts (the terminalus.* copy of S2), globals.ts (6.3), testids.ts (7.1), css/ (8.2)
    projects/                   the projects window: components and their *.cases.ts
    project/                    frame, tab list and strip, layout, panels
    terminal/                   the island (section 5)
    plugins/                    host.ts, caps.ts, slots.ts, loader.ts, worker-host.ts (section 6)
renderer/dist/                  the build output: ignored by the dist/ line of .gitignore, staged with the app
```

Answers §3.4 says `renderer/next/adapter/`; plan §2.1 says `src/adapter/`. This note follows the plan.

### 1.2 Who owns which state (plan §2.2)

| State | Owner | Read | Changed |
|---|---|---|---|
| A drag in progress, an open menu, the held Ctrl+Tab list, the search text | the component's Model | in the view | messages |
| The active tab, the focused layout part, the recent order | a provider on the project root (`Component.provide`) | `reads` | `$.send` |
| The layout in memory (P34) | a provider on the project root, seeded from `layout:get` before the first tabs | `reads` | `$.send`, then the command `layout:set` (P35: 5 s retry pause after a failed write, at once on `beforeunload`) |
| The tabs of the window | main: the query `TermList` (`term:list` without `open`) | query | `term:create`, `close`, `reorder`, `hide`, `unhide`, `update`, then `term:changed` |
| The projects, the rail, the project | main: queries on `projects:list`, `projects:rail`, `project:info` | query | commands, then `projects:changed`, `projects:railChanged`, `project:changed` |
| The settings | main: the query on `settings:get` | query | `settings:set`, then `settings:changed` |
| The four preferences | main: the query on `prefs:get` (section 3) | first read, then query | `prefs:set`, then `prefs:changed` |
| The plugin list | main, read once by the plugin host as today (H3) | `plugins:list` | the settings decide on or off |
| Terminal bytes | the island only (section 5) | the TermStream inbox | never in a Model |

Main's answer is the truth: no component keeps a copy of a query's value. Every query on main's data has
`staleTime: "Infinity"`, so it refetches only when it is invalidated, not on a host edge (`Query.ts` at the tag, the
options list: "A stale entry is still served at once; it refetches … on a host edge … or when it's invalidated").

### 1.3 The adapter

- **`Bridge`** is a `Context.Service` whose value is `window.kermach`, typed `KermachBridge`. `Bridge.layer` reads
  `window.kermach` once. It is the only reader, and the test of 1.7 holds it.
- **`fake.ts` fakes the bridge, not the clients.** The spike faked one client (`FakeTerminalsClient`). A fake
  `KermachBridge` lets the lift, the flat clients, the retry rule and the EventHub run unchanged in the tests and the
  workbench. The fake records every call in the order made, answers from fixture data, and can fire every event.
- **The flat client of a group** is built from the contract's member table `BRIDGE` (`contract/bridge.ts:66`): for each
  tag it finds the member and its argument form (`fields`, a positional tuple, one argument or none) and calls it. No
  member is written by hand. Since #131 every member's parameters come from the contract's payload, so the call site is
  typed by `PayloadOf` and `AnswerOf`.
- **The EventHub** subscribes once per event channel, on the page's start, and removes every listener with its scope.
  - A coarse "ask again" event publishes a Reactivity key (`Reactivity.invalidateUnsafe`), as the spike did:
    `term:changed` → `term:list`, `projects:changed` → `projects`, `projects:railChanged` → `rail`,
    `project:changed` → `project`, `settings:changed` → `settings`, `prefs:changed` → `prefs`,
    `tabIcons:changed` → `tabIcons`.
  - An event a component acts on (`term:exit`, `term:show`, `term:hide`, `term:lost`, `win:blur`, `win:focus`,
    `update:progress`, `plugin:event`) is a stream of the hub that a `Subscription` turns into messages.
  - `term:lost` is a plain listener. It never retries (main-design §1.4: main owns the reconnect).
  - `term:data` does not go through the hub: it goes to the TermStream of section 5.
- **The pause of 250 ms stays.** At the tag, invalidating a watched entry "refetches at once, a fetch in flight is
  restarted" (`Query.ts:290-291`). Agent states come in bursts of up to 20 a second, so a key per event would ask main 20
  times a second. Today both windows ask at most once per 250 ms and never while an answer is outstanding (`SYNC_GAP`,
  `project-page.js:2314`; `GAP`, `projects-page.js:513`). The hub keeps both halves of that rule for `term:list` and
  `projects`:
  - the pause: the first event after a quiet publishes at once, later ones in the pause publish once at its end;
  - no second call while the first is out: every call of a member goes through `adapter/call.ts`, so the adapter counts
    the calls of each tag that have not answered yet. While one is out, the hub only notes that an event came; it
    publishes when the answer arrives. A restart of the fetch by the cache (`Query.ts:290-291`) never happens, because
    no key is published while a fetch is in flight.

  The unit test of the hub fires 20 `term:changed` events with a fake bridge that answers after 400 ms, and checks that
  `term:list` was called twice: the first event and one after the answer.

### 1.4 The lift

**One helper over a group:** `liftGroup(group)` gives a renderer-side `RpcGroup` with one `Rpc.make` per contract `Rpc`:
the same tag, the same payload schema, the success without its error members, and an error schema. The spike lifted one
`Rpc` by `successSchema.members[0]`. That is enough for `term:list`, not for the contract: the answers have six forms.

| Form of the contract's success | Operations | Lifted success | Lifted error |
|---|---|---|---|
| `orError(S)`: `S` or `{ error }` | most invokes, `term:list` among them | `S` | `Denied` or `IpcError` |
| a union of several values and `ErrorAnswer` | `term:image`, `codexHook:status`, `codexHook:recheck`, `projects:canHistory`, `layout:get`, `link:has` | the union without `ErrorAnswer` | `Denied` or `IpcError` |
| a union whose error member carries more fields | `projects:create` (`{ error, field? }`), `projects:removeCopy` (`{ error, dirty? }`) | the members without a required `error` | `Denied` or `IpcError` with `detail`: the error member's other fields |
| an `error` that is part of the value | `apikey:check` (`{ ok, error? }`), `link:has` (`{ has, dir?, error? }`) | kept as it is: `error` is optional there and the page reads it as a value | as the row it is in |
| a value that answers a refusal with `false` | `term:paste`, `projects:canCopy`, `projects:isCopy`, `projects:orcaHas`, `projects:canHistory` | as it is: `false` cannot be told from a refusal | `IpcError` for a rejected invoke only |
| not lifted | `plugin:call` (`Schema.Unknown`, `{ error }` or `{ error, mainOff }` is the plugin's answer), the sends, the sync reads | as it is | `IpcError` for a rejected invoke only |

Two operations are in two rows, because both rules apply to them. `projects:canHistory` is
`Boolean or { git } or ErrorAnswer`: the lift removes `ErrorAnswer` (row 2), and its `false` stays a value (row 5).
`link:has` is a union with `ErrorAnswer` (row 2) whose success member also has an optional `error` (row 4). The type test
of this section takes each operation's lifted success from one place, the helper, so it does not matter in how many rows
of this table the operation appears.

- The helper finds the error members structurally: a `Schema.Struct` member of the union with a required `error`
  key. `layout:get`'s `Record` member also fits `{ error }`, so the members are tested in the order of the union, the
  error member last, and an answer with a string `error` and nothing else is the error.
- **The refusal text comes from `contract/errors.ts` (`Refused`),** not from a copy. The spike copied
  `'вызов не из окна программы'` into the renderer. S3 changes main's strings, and the refusal must stay equal on both
  sides; one source keeps it so.
- **`detail` keeps what the page reads.** `projects-page.js:849` shows `res.field`; `:1184` lists `r.dirty`. The update
  codes (`busy`, `cancel`, `digest`, `nodigest`, `url`, `stale`, `dialogs.js:1533-1551`) are the `error` text itself:
  the UI reads `IpcError.message`, as the legacy page reads `r.error`.
- **The type test** (`lift.typecheck.ts`, under `scripts/typecheck.cjs`) proves for every lifted operation:
  `Rpc.Payload` of the lifted `Rpc` equals `PayloadOf<tag>`, and the lifted success together with the error members
  equals `AnswerOf<tag>`. The spike's `Same<A, B>` is the check; it runs over the group's tags by a mapped type, so an
  operation added to the contract is checked without a line written for it.
- **The lift goes** when errors move onto the wire, after 05 (plan §8).

### 1.5 Reads, writes and retries

A read is retried at most twice, 100 ms apart (`Schedule.spaced`), and only when the invoke was **rejected**
(`IpcError` with `reason: "rejected"`: Electron's "Error invoking remote method", for example a handler not registered
yet). An `{ error }` answer is main's answer: the legacy page shows it at once, so it is not retried. Retrying it would
also add calls the baselines do not have.

| Kind | Operations | Retried |
|---|---|---|
| Reads | `term:list` without `open`, `term:sleepState`, `term:ctxDefault`, `term:image`, `codexHook:status`, `agents:list`, `agents:named`, `projects:list`, `projects:presets`, `projects:orcaHas`, `projects:canCopy`, `projects:isCopy`, `projects:canHistory`, `projects:rail`, `project:info`, `layout:get`, `plugins:list`, `settings:get`, `apikey:get`, `link:has`, `prefs:get`, `settings:first` | yes, on a rejected invoke |
| Writes | `term:create`, `attach`, `close`, `restart`, `reorder`, `hide`, `unhide`, `update`, `warm`, `ctxWin`, `paste`, every `projects:*` that changes the list, `layout:set`, `settings:set`, `settings:dir`, `apikey:save`, `tabIcons:add`, `tabIcons:remove`, `update:*`, `app:stop-all`, `link:open`, `link:project`, `link:terminal`, `prefs:set`, `prefs:import`, every send | never |
| Reads with an effect outside | `term:list` with `open: true` (starts the tabs of the file again, `handlers.ts:372-383`), `projects:pick` and `settings:pickDir` (a dialog), `update:check` and `apikey:check` (the network), `clip:read` (writes a picture file, `main/main.ts`), `codexHook:recheck`, `app:autostart` | never |
| Plugins' calls | `plugin:call` | never: its commands are the plugin's |

`term:list` with `open` is a command, `Revive`, sent once when the project page opens, not the query `TermList`.

### 1.6 Errors

- `Denied { channel }`: the answer is the refusal of `sender.refused()`. `IpcError { channel, reason, message, detail? }`:
  `reason` is `"answer"` for an `{ error }` answer and `"rejected"` for a rejected invoke.
- **No other tags.** Today's answers have two texts that look like kinds, «нет связи с демоном»
  (`main/terminals/service.ts:357`, `:641` and others) and «демон не ответил за N с» (`main/daemon-link-core.ts:60`). A tag
  would match on that text. Some texts of the same answers go through `i18n.t`, and S3 changes main's strings, so a match
  would break silently. No page today acts differently on them: it shows the text. Q8.

### 1.7 The adapter-only test

A unit test reads every `.ts` under `renderer/next/src/` outside `adapter/` and fails on `window.kermach`,
`window.terminalus`, `globalThis.kermach`, `ipcRenderer` and a bare `kermach.` read of the global. It is the way
`test/unit/main-layers.test.mts` checks main's layers. The same test holds two more rules:
- `localStorage` appears only in `adapter/prefs-import.ts` and `shared/moved.ts`;
- `sendSync` appears nowhere in `renderer/next/` (plan §7).

## 2. The first read (plan §2.4)

### 2.1 The entry

| Field | Value |
|---|---|
| Tag | `settings:first` |
| Group | `settings` (answers §3.5: the preferences are read "through the `settings` group and the first read") |
| Kind | invoke, positional, one argument that may be left out |
| Payload | `[{ parts?: Array of "look", "dict", "schemes", "version", "tabIcons", "prefs" }]`: no argument means every part |
| Success | `orError(FirstRead)` |
| Access | `app` |
| Refusal | the usual `{ error }` |

`FirstRead` is a struct:

| Key | Schema | Today's source |
|---|---|---|
| `look` | `Schema.NullOr(Look)` | `settings:look` (`settings.ts:890`) |
| `dict` | `LangDict` | `settings:dict` (`settings.ts:894`) |
| `schemes` | the schema of `settings:schemes`; gone with D-090 | `settings:schemes` (`settings.ts:892`) |
| `version` | `Schema.NullOr(Schema.String)` | `settings:version` (`settings.ts:889`) |
| `tabIcons` | the schema of `tabIcons:list` | `tabIcons:list` (`main/tab-look.ts`) |
| `prefs` | `Prefs` (section 3.1) | `prefs:get` |

The settings are not in it. `settings:get` stays its own query: its handler sets the window's zoom before it answers
(`settings.ts:838-842`), so the page computes the terminal font from the zoom already in force (S13, P25).

`parts` lets the Settings dialog ask again for `schemes` and `version` when it opens. Today it reads them sync then
(`dialogs.js:906`, `:1467`). So no async twin of those two channels is added. The legacy page keeps its six sync channels
until S10.

### 2.2 Main's handler

One handler in the `settings` part (`main/settings.ts` `register`, beside the sync reads at `:889-894`). It calls the same
functions the sync channels call: `look()`, `i18n.dict()`, `schemes()`, the version, the tab icons, the preferences and
the window's page. So both pages get the same values. It runs once per window that opens, before the first paint. A
change to it is a change on main's start path: the main-start measure of plan §4 applies.

Main's channel table `main/ipc/channels.ts` gets a row for each new channel, as `test/unit/ipc-adapter.test.mts` demands.

### 2.3 The page's start, in order

1. The HTML has the CSP, the links to the CSS files (8.2), and one inline rule: `html:not([data-ready]) body { visibility: hidden }`.
   Both pages also have the frame of their first picture (`#first`, D-065, D-068), which is seen until step 8, and before the
   sheets a script with the look, which the scheme answers itself (`main/first-look.ts`): no call of the bridge, no text.
2. The entry runs `settings:first`.
3. It applies the look: the CSS variables, `data-ui` and `data-mode` on `<html>` (S1, ported from `theme.js:28-122`).
4. It sets the dictionary (S3) and the own icons (S4).
5. It runs the one-time copy `terminalus.*` → `kermach.*` (S2, `shared/moved.ts`, the same block as `theme.js:8-25`).
   The plugins' keys need it (T1 checks `kermach.roadmapTab`), and so does the import.
6. It runs the import of the preferences, if the first read says it is not done (3.3).
7. It installs the page surface of section 6.3 (`window.I18n`, `window.Dialogs` and the others), before any plugin tag.
8. It mounts the root (`BrowserHost.mountEffect`), takes `#first` away and sets `data-ready` on `<html>`. The root has the `fallback` of
   `shared/failed.ts` (#262, `docs/answers-05-s7.md` §4): a root whose view throws shows a short text (`t('page.failed', …)`)
   and writes one line with the cause in the journal (`bridge.log`); each child component of the project frame shows its
   own text in its place (`t('page.partFailed', …)`) and the frame writes the line. Until request 18b the dictionaries
   have no such keys and the English fallback of `t()` is shown.

If the first read fails or is refused, the page mounts with the defaults: no look (`theme.css`), no dictionary, no own
icons. A refused sync read gives the legacy page the same (`null`, `[]`). No journal line is added for it.

### 2.4 The bridge member and the preload

- `contract/bridge.ts` `BRIDGE`: `settings.first: invoke('settings:first')`, and the `prefs` members of 3.2.
- `main/preload.ts` gets the matching members. The preload is typed `satisfies KermachBridge`, so a missing member fails
  the type check.
- `test/unit/preload-bridge.test.mts` checks the new rows as it checks the others.
- The legacy pages never call the new members.

This is a file of `main/` the fence of plan §1 (3) does not list. Q3.

### 2.5 Language

`settings:dict` answers `null` for Russian today: Russian is the source language (`contract/shapes.ts` `LangDict`).
The new pages are written with English texts and keys (plan §2.9). So under Russian they need `ru.json`, which S3 writes.
The first read gives the Russian dictionary once `ru.json` exists. Until then a new page under Russian shows English.

This is an order constraint: S3 is on `main` before S5 makes the new projects page the default in channel `next`.

### 2.6 Is the first frame right, and what "the first window" is

- **No wrong colours (t257).** Main creates both windows with `show: false` and `backgroundColor: settings.background()`
  (`project-window.ts:120`, `projects-window.ts:773`), a colour taken from the same look. The page's body is hidden until
  step 8. So the first frame the person can see is that background, and then the frame drawn in the look's colours.
  On both new pages the first frame is the frame of the window in those colours (D-065, D-068).
- **No untranslated frame (t258):** the text is drawn only after the dictionary is set.
- **The window is shown at `ready-to-show`,** as today (no change to main's start). This design expected that on the new
  page the event could come before `data-ready`, with the blank background on screen. The order depends on the
  computer, so neither is assumed:
  - on the owners' desktop (18.12.2026) `data-ready` came before `ready-to-show` in every start of the new projects
    page, about 40 ms (`docs/answers-05-pages-ab.md` §2);
  - on a laptop (#251) `ready-to-show` came before `data-ready` in 11 of 13 starts.
- **So "the first window" of the A/B** is, from the sitting after `e21189c` on (`docs/answers-05-s7.md` §5), on both
  pages, legacy too: the later of `ready-to-show` and the page's first contentful paint, in each start. The window can be
  seen only from `ready-to-show`, and its content only from that paint: a body with `visibility: hidden` paints no
  content, so on the new page it is the first frame with content, which can come a frame after `data-ready` (#251: the
  font work of that frame is covered neither by `ready-to-show` nor by `data-ready`).
  - The perf script reads the moments from the page's performance buffer, with a `PerformanceObserver` and
    `buffered: true`, so the time of its injection does not matter: the entries `first-paint` and `first-contentful-paint`,
    and the mark `performance.mark('data-ready')` that `mount.ts` makes where it sets the attribute. Until then it waited for the
    attribute with a `MutationObserver` and noted a `data-ready` set before the injection at the time of the injection.
  - The table prints `ready-to-show`, `data-ready` and the first contentful paint beside the key.
  - The gap is the first paint − `ready-to-show`, the time the window stands empty. Over 100 ms it stops the stable flip (the
    owners, 24.12.2026). The frame of a new page makes its first paint (D-065, D-068); it has no text and no image, so
    it is no contentful paint. The time to the first contentful paint is printed beside the gap and stops nothing.

  - A window that is never shown (the perf script stubs `show`) gets no paint entry at all, `first-paint` neither,
    though the page reports itself visible (`document.visibilityState` "visible", `document.hidden` false) and main
    reports the window not visible (`isVisible()` false). Seen on a laptop, 18.12.2026, on both pages
    (`PB_DIAG` of `scripts/perf-baseline-main.cjs`). So `fp_ms` and `fcp_ms` are measured only where the window is shown.

  History: Q4 compared legacy `ready-to-show` with new `data-ready` alone; on 18.12.2026 the key of the new page became
  the later of `ready-to-show` and `data-ready` (`docs/answers-05-pages-ab.md` §4), and §8.1 of the measure doc holds for
  `e21189c` by that key; then the paint (`docs/answers-05-s7.md` §5).
- **A window check proves t257 and t258** on a light theme and a Ukrainian dictionary: when the body becomes visible, the
  variables and the translated labels are already there.

## 3. The four preferences (plan §2.5)

### 3.1 The file

`window-prefs.json` in the data folder, beside `settings.json`:

```
{ "v": 1, "imported": true, "rightWidth": 420, "sideOff": { "<project path>": true },
  "rail": { "show": "…", "height": "…", "px": 0, "order": "…", "back": "…" }, "grpOff": { "<group id>": true } }
```

- A missing key is the default. The default `rightWidth` is not written (P10).
- Before the import, `kept` lists the top-level keys `prefs:set` wrote (`rightWidth`, `sideOff`, `rail`, `grpOff`), a
  reset to the default that removed the key too, e.g. `"kept": ["rightWidth"]`. The import leaves those keys alone,
  fills in the rest, and drops the list; after the import it is not written (#190, docs/answers-05-s5.md §3). The
  answers of `prefs:get`, `prefs:set` and `prefs:changed` do not carry it.
- `sideOff` stays keyed by the project's path, as the `localStorage` key is, so the import is exact.
- It is written the way `settings.json` is (`settings.ts:485-493`): the whole file to `.tmp`, then a rename. A failed
  write is one journal line, `настройки окна: window-prefs.json не записан: …`.
- A missing file is the defaults, silently. A corrupt file is the defaults and one line, as `settings.json`
  (`settings.ts:477-480`).
- The journals stay in Russian in 05 (plan §0.3).

### 3.2 The channels and the event

All in the group `settings`, access `next` (D-036, docs/answers-05-s4.md §3.1: the two new pages only; a legacy page
gets the usual refusal, as a foreign one), the usual refusal.

| Tag | Kind | Payload | Success |
|---|---|---|---|
| `prefs:get` | invoke, none | | `orError(Prefs)` |
| `prefs:set` | invoke, positional | `[patch]`: `rightWidth` (a number, or null for the default), `sideOff` (a map to merge, `false` removes a path), `rail` (whole), `grpOff` (whole) | `orError(Prefs)` |
| `prefs:import` | invoke, positional | `[the values read from localStorage]` | `orError({ imported: boolean, prefs: Prefs })` |
| `prefs:changed` | event | `Prefs` | |

- After a write, main sends `prefs:changed` only to the windows on a new page (D-036; `main/sender.ts` `nextPage`), in
  the loop `settings:changed` goes by (`settings.ts:501-506`). That keeps the rail's live sync between windows (spike
  answers §3), which the `storage` event gives today (P7).
- The query on `prefs:get` has `reactivityKeys` for `prefs`. The command `prefs:set` has no `invalidates`: the event
  comes back to the writing window too, and the tag's docs say to pick one of the two per query (`Query.ts`, the
  options list).
- A drag of the right panel's edge keeps the width in the Model and sends `prefs:set` once, at its end (answers §3.5).

### 3.3 The import, and two windows on the first run

- **When:** at step 6 of 2.3, on the new project page only, when the first read's `prefs.imported` is false.
- **Only the project page imports** (docs/answers-05-s4.md §2, D-036). The projects page asks its first read without
  the part `prefs` and never calls `prefs:import` (`renderer/next/src/first-read.ts`). The four keys are the project
  window's, and the projects window flips first (plan S5): an import by the projects page would set the mark while
  the legacy project page goes on writing `localStorage`, and the changes until the project window flips would be
  lost.
- **Only after the t1409 carry-over.** The preload copies the `file://` storage into this origin on the first
  `kermach-app` page (`main/preload.ts:11-25`) and sets `kermach.legacy`. Without that mark the import is put off to the
  next start. Otherwise a person coming from 1.0.x would import empty values and the mark would stop a later import. A
  clean data folder gets the mark too: the snapshot of an empty storage is `{}`, and the spike's journal says «перенос
  localStorage: применён, метка записана».
- **What is read:** `kermach.rightWidth`, every `kermach.sideOff:*` key, `kermach.rail` (or the old `kermach.railOff`,
  turned into `rail` as `project-page.js:259-280` does) and `kermach.grpOff`.
- **Where the values live.** `file://` and `kermach-app://app` have separate stores. Only the project page writes the
  four keys: `project-page.js:246` (`sideOff`), `:280` (`rail`), `:2183` (`grpOff`), and `right-resize.js`
  (`rightWidth`), which only that page loads. The project page is on the scheme since t1404. So the scheme's store holds
  the current values, and the new project page reads them there. The legacy projects page on `file://` writes none of them.
- **Main decides.** The first `prefs:import` writes the values and the mark `imported: true`. Main's handlers run one at a
  time, so a second project window that sends its import a moment later finds the mark and gets `imported: false` with the
  current values. The page then uses main's values.
- **Nothing is deleted from `localStorage`:** the legacy page may still be used.
- **One journal line** on the import: `настройки окна: перенесены из localStorage (N ключей)`. It is new, so it has a
  D-entry; the second driver sees it on the first launch of each session.

The upgrade from 1.2.0 is checked in the live app by the phases `seed` and `upgrade` of `run-pages.cjs`
(`test/smoke/upgrade-1.2.cjs`): the localStorage of that version, written without the legacy page, comes to `window-prefs.json`.

### 3.4 Going back to the legacy page

The legacy page reads `localStorage`, which the new page never writes. After a switch back, the legacy page shows the
values from before the switch. After a switch to the new page again, the new page shows main's values; there is no second
import. The Ukrainian release notes say so. Q10.

## 4. The setting, the switch and the pages (plan §2.6)

### 4.1 The name and the values

- **`pages`** in `settings.json`: `{ "projects": "legacy" or "next", "project": "legacy" or "next" }`. Either key may be
  missing.
- **Absent by default.** It is not in `DEFAULTS` (`settings.ts:74-93`), so `settings:get`, `settings:changed` and the
  `settings.json` of a fresh data folder stay as in the baselines. `clean()` keeps a valid value read from the file.
- **`settings:set` drops a `pages` key of a patch.** There is no control in the interface (plan §2.6). Built-in plugins
  can call `caps.settings.set`, and a page should not flip itself. The person changes it by editing `settings.json` or by
  the switch, and the release notes say how.

### 4.2 The switch and the default

- **The switch:** `--pages=next`, `--pages=legacy`, or per window `--pages=projects:next,project:legacy`. It is read once
  from `process.argv` at main's start. It survives the app's own restart, which keeps every argument but `--project`
  (`app.ts:769-781`). A second launch's arguments do not change it.
- **The order:** the switch, then the file, then the default.
- **The default** is a table in a new `main/pages.ts`, changed by the steps that flip a window:

| Window | Channel `next` | Stable |
|---|---|---|
| projects | `legacy` until the end of S5, then `next` | `legacy` until the flip in S9, then `next` |
| project | `legacy` until the close of S8, then `next` (`docs/answers-05-s9.md` §3.1) | `legacy` until the flip in S9, then `next` |

No environment variable selects the page. The spike's `KERMACH_NEXT_PAGES` goes (plan §1 (4)).

### 4.3 Loading the pages

- **The project window:** `legacyStorage.take()`, then `loadURL(pageUrl('dist/project.html'))` or `pageUrl('index.html')`
  (`project-window.ts:157-160`).
- **The projects window:**
  - on `next`: `legacyStorage.take()`, then `loadURL(pageUrl('dist/projects.html'))`, from the scheme;
  - on `legacy`: `loadFile(TARGETS.projectsPage)`, as today: it stays on `file://` (plan §2.6).
- **Why the projects window waits for `take()`:** it is usually the first window. If its page were the first
  `kermach-app` page before the snapshot is ready, the preload would get `null`. The carry-over, and with it the import,
  would then wait for a later start. Once `legacy-storage.done` exists, `take()` resolves at once
  (`legacy-storage.ts:68`), so only the first start after an upgrade waits, and only on `next`.
- **Main remembers which page each window loaded.** The mark of section 5.3 goes only to new pages.

### 4.4 The sender list

S4 adds `dist/project.html` and `dist/projects.html`, from the scheme only, to the list D-032 left (`main/sender.ts:14`),
as the spike did (`b376ed1`, `main/sender.ts`). Its test refuses every address of spikes §1.3: the new pages from
`file://`, another `.html` of `dist/`, a chunk, the sources in `renderer/next/`, `plugin-worker.js`, `projects-page.js`, an
own plugin's file, another host of the scheme, `https:` and a subframe.

## 5. The terminal island: the attach order and its test (plan §2.7)

### 5.1 What main delivers today (read in the code)

1. A window gets a tab's output only while it is attached to it, as `term:data { sid, data }` (`dispatch.ts:67-69`).
2. On `term:attach`, main first drops this window's previous subscription to that tab (`dispatch.ts:54-59`). Then it
   emits the «new conversation» line, if there is one (`:63-64`), and asks the daemon.
3. The daemon answers with the snapshot. Main emits it as one `term:data` before any live output of the new
   subscription: the reply's `sync` runs before the next frame is parsed (`daemon-wire.ts:92`, `:139-144`). The live
   output follows with no gap and no repeat: the daemon holds it while it prepares the snapshot
   (`daemon/next/infra/Screen.ts:191-202`).
4. The reply of `term:attach` is `{ ok }`, sent after the snapshot's event. The legacy page relies on the event reaching
   it first («the screen snapshot arrives before the reply», `project-page.js:2323`). Section 11 lists this.
5. `term:create` attaches the creating window itself (`service.ts:462`). The snapshot comes before the create reply,
   before the page knows the `sid`. The legacy page keeps such output in `pending` (`project-page.js:2328-2329`).
6. "Hide to background" removes the window's subscription (`agent-task.ts:526`), and "show" is a new attach.
7. On a lost link, main drops every subscription and sends `term:lost`. The page attaches each tab again after the next
   list (`project-page.js:2223-2245`).
8. **A redraw of an attached tab (Ctrl+Shift+R, X12)** resets xterm and attaches again (`project-page.js:441-449`). Output
   of the old subscription that main emitted before it handled the request can still be on its way to the page. Nothing
   on the wire separates it from the new snapshot. It lands on the reset screen, and the snapshot repeats it: lines can
   come twice in the scrollback. This is a legacy gap.

In cases 5, 6 and 7 no old output can come from main after the reset: in 6 and 7 the subscription is gone before the page
resets, and events to one window keep their order.

**Amended in S6 (17.12.2026): the queue inside xterm.** That holds between main and the window, not inside xterm.
`write` only queues a chunk, and xterm parses it later (`src/common/input/WriteBuffer.ts` of 6.0.0). `term.reset()` works at
once and leaves the queue alone (`src/common/CoreTerminal.ts`). So output written and not parsed yet is drawn after a direct
reset, and the snapshot repeats it. This can happen in 7 and 8, on the legacy page too.

9. **The page is loaded again** (read in S6): main drops a window's subscriptions only when the window is destroyed
   (`dispatch.ts`, `destroyed`), so the subscription of the page before writes to the new page until its first
   `term:attach`, and the snapshot repeats that output. The mark of 5.3 covers it.

### 5.2 The order in the adapter and the island

- **One listener on `term:data`,** set when the page starts, before the first `term:list`, `term:create` or
  `term:attach`. It is the TermStream, in the adapter.
- **An inbox per `sid`:** a chunk for a `sid` no island holds goes to its inbox (fact 5).
- **An island claims its `sid`** when its mount runs. The inbox is written to it at once, in order. From then on, each
  chunk is written in the listener itself: no timer, no batching, no Effect per chunk. xterm batches its own parsing.
- **An island attaches only after it has claimed,** so a snapshot that comes before the reply finds a writer or the
  inbox. Nothing waits for the reply.
- **The reset is written, never called (S6):** the sequence `ESC c` goes through the writer, so it keeps its place in xterm's
  queue. The new page does not call `term.reset()`. Run on `@xterm/headless` 6.0.0 with A and B written, the reset, the
  snapshot «A B», then C (`test/unit/renderer-term-stream.test.mts`):

  | The reset | On the screen | Old output cut inside an OSC sequence, then the snapshot «A B» |
  |---|---|---|
  | `term.reset()` | A, B, A, B, C: twice | not run |
  | `ESC c` through the queue | A, B, C | A, B |
  | `term.reset()` in the callback of an empty write | A, B, C | empty: the snapshot is lost |
- **With the mark of 5.3:** an attach mark for a `sid` clears its inbox, or resets the claimed writer. The mark comes
  before the «new conversation» line and the snapshot, so whatever came before it is old and the snapshot holds it. The
  redraw then sends the attach and resets nothing itself.
- **Without the mark:** the redraw resets, then attaches, as the legacy page does, and fact 8 stays.
- **The inbox of a `sid` that leaves** the window's `term:list` answer is dropped (`listing()`), but not while a
  `term:create` is out, and not if it began after the list was asked for. A tab that is closing needs no rule of its own:
  its last output waits in the inbox until the next list, which no longer has the tab.
- **The keys go out raw.** The island's keystrokes and resizes go through plain functions the TermStream gives
  (`input(sid)`), not an Effect per key (the echo, S1). They stay inside the adapter, so the rule of 1.7 holds.

### 5.3 The redraw gap and the mark

The fix is one event, `term:attached { sid }`, emitted by `attachTo` right after it drops the old subscription
(`dispatch.ts:59`) and before the «new conversation» line.
- Main sends it only to windows on a new page (4.3). The legacy baselines do not move.
- The second driver sees it under its D-number.
- It touches `main/terminals/dispatch.ts` and `contract/events.ts`, both outside the fence of plan §1 (3), so the owners
  decide. Q2.

### 5.4 The attach test

A unit test on the adapter: a fake bridge fires events, and a fake writer stands in for xterm. Each case writes output
during the attach and checks that the writer got every byte once, in order. The fake writer must parse later, as xterm does:
one that parses at once does not see a direct reset (5.1, amended).

| Case | The events, in order | Red against |
|---|---|---|
| create | `term:attached`, snapshot, live, the create reply, then the claim | an inbox that starts at the claim, or a claim after the reply: the snapshot is lost |
| first attach | claim, request, `term:attached`, snapshot, live, the reply | a writer set at the reply: the snapshot goes to the inbox and is written after live output |
| relink after `term:lost` | old output not parsed yet, `term:lost`, list, request, `term:attached`, snapshot, live | a direct `reset()`: the old output comes twice |
| show after background | `term:hide`, then on show request, `term:attached`, snapshot | a page without the mark: output that came after the release comes twice |
| attached again by main before the claim (S6) | old output, `term:attached`, snapshot, live, the claim | a mark that does not clear the inbox |
| redraw with old output in flight | claim, live A, request, live B (old), `term:attached`, snapshot (holds A and B), live C | the legacy order (reset, then request): B comes twice |
| the page is loaded again (S6) | old output, claim, request, `term:attached`, snapshot | a page without the mark: the old output comes twice |
| redraw with output written and not parsed (S6) | claim, A, request, `term:attached`, snapshot (holds A) | a direct `reset()`: A comes twice |

Each "red against" is a variant of the TermStream kept in the test file and run with the same cases: the plan's
"red first against a wrong order". The island in a real
window is covered by the second driver (`project-three-tabs`) and the twin of T2.

### 5.5 The island's shape

- **A mount per tab:** `Mount.makeStream("Xterm", { args: { sid, font, theme } }, …)` in `src/terminal/island.ts`. The body
  makes xterm and its addons from the bundle, in an `Effect.acquireRelease` tied to the element. It gives xterm its first
  size, which main hears, then claims the TermStream, then tells the page `opened` with the size. The page asks for the
  attach on `opened`: so the claim is always there before the snapshot. The `changes` of new args set the font and the theme
  without making xterm again (`07_browser/10_mounts.ts`). The args `visible` (WebGL) and `copySelect`, and the tab keys
  (close, recent, next) as more stream elements, come with the requests of S6 that build X3, X6 and X4.
- **The class `Terminal` is a name of the window**, as on the legacy page, set by a static import of `project.ts`, so it is
  there at `dom-ready`: the measure of the terminal (`scripts/perf-term-main.cjs`) puts its marks on it.
- **Each entry brings its own root** to `start` (`mount.ts`), so xterm is in the code of the project page only.
- **The panes are never moved in the DOM** (P25). All panes are one keyed list in creation order, appended only, and the
  layout places them with CSS. BrowserHost moves keyed nodes with `moveBefore` where it can (`BrowserHost.test.ts:1146`),
  but an xterm with a WebGL canvas is not moved at all.
- **`data-sid`** is on every pane and on every tab of the strip and the list: main waits for it before `term:show` (P38).
- **Hidden tabs keep streaming:** a claim lasts as long as the tab exists, whether it is on screen or not. There is no
  pause on hide and no replay on show. `visible` only decides WebGL.
- **WebGL** is used only for tabs on screen and given back after leaving it, within the window's budget of 16 contexts
  (X3). A lost context writes the same journal line and draws with the DOM renderer.
- **The X rows** are ported from `terminal.js` into modules of `src/terminal/`: links, link menus, paste, selection,
  file drop, keys, the image card, the redraw, the cursor rules (X2). Each gets unit tests by its row id. X2's module runs
  the cases of `test/unit/infra/keep-cursor.test.mts`, as the daemon's copy does.
- **`window.KermachTermTabs`, `KermachTermClose` and `KermachTermBuffer`** (t1052, t1099, t1231): the new project page
  offers them, because main calls them through `executeJavaScript` for `kermach tab list`, `tab close` and `tab buffer`
  (`plugins/browser/cli.js:1063`, `:1070`, `:1112`, `:1135`).

## 6. The plugin host (plan §2.8)

### 6.1 The v1 host, exactly

- **`makeHost` and `makeCaps`** (`project-page.js:2591-2690`) are ported as `src/plugins/host.ts` and `caps.ts`. Every
  member and every answer stays as in `contract/plugin.ts` (`BuiltInHost`, `Caps`, `CoreHook`, `UserHost`).
- **The caps give plugins today's raw answers** (`{ ok: true }` or `{ error }`), not the lifted ones. `adapter/raw.ts` is
  the plugin host's own view of the bridge. The lift is for the shell's own components only.
- **`host.openTab`** goes through the same create path as the "+" menu, and refuses `human` and `bypass` (t851).
- **`host.terminals()` and `onTerminals(cb)`** are read from the tab model. The watchers are called for a change, not
  after each redraw as the legacy page does (`:934-936`): D-057.
- **`kermachPluginCore`** is called at load whether the plugin is on or not, with the same `caps` and `call`.

### 6.2 Slots and page tabs

- **The places:** the shell renders `#bottom`, `#right` and `#sideFoot` with these ids, because T6 reads
  `#bottom [data-plugin]` and the plugins add rows `#plugin-<id>` (T1 reads `#plugin-roadmap`).
- **Each place is handed to the host by a `Mount`.** The view gives the element no children and controls none of the
  attributes the plugins change, `hidden` first: BrowserHost "puts controlled properties back" on a render
  (`BrowserHost.test.ts:1376`), and a plugin removes `hidden` itself.
- **The shell reads the places** with a `MutationObserver` in the mount, turned into messages: the plugin rows that
  make the right-panel tabs and the header sections (P8, P9, `kermach:rtabs`).
- **The bottom line (P12, request 16 of S7)** is not read back into the model: its mount (`project/bottom.ts`) puts the
  two own items of the page into `#bottom` by hand, the button `#needYou` and `#cacheLeft`, because the view may give the
  place no children. Where all the parts stand is said by `order` in the style sheet, not by who came first. It draws them with
  each change of the page and every 15 s for the cache countdown, hides the line when it has no visible child (the loader's
  rule), and toggles the class `waiting` of the body. The terminal area measures itself (`terminal/fit.ts`), so whether
  the line is seen is not a message: nothing in the model reads it.
  Since 1.5.0 (D-101) the same mount makes the line work for a person (`project/bottom-parts.ts`): the hint of a part from its
  `data-tip`, one stop of Tab with ← → Home End, and `data-room`, the step of less room, which is measured. Git and Limits draw
  plain elements, so the `Toolbar`, `Tooltip` and `Meter` of the kit, which draw only their own, are not used here.
- **The header sections (P8, request 16 of S7)** come from `#sideFoot`: its mount (`project/nav.ts` `SideRows`) hides
  the place once, reads the rows `#plugin-tasks` and `#plugin-automations` (their text on one line, the dot `.dot` of a
  new result, none when the row is hidden or not there) after each change of the place, and tells them to the frame. It
  waits for a timer, not a frame (t2113): a hidden window has no frames. A press on "Tasks" or "Automations" goes back to
  the mount as `press`, which clicks the row. "Projects" is `projects:window` (a refusal is a line of the journal),
  "Dashboard" the command `dashboard:open` of its plugin, "Settings" the dialog of the window.
- **`host.pages.addTab`, `removeTab`, `setTab`, `show` and `isActive`** are messages into the shell's tab model. A page
  tab gets a `.pane` element from the shell, in the panes list of 5.5, and the plugin gets it as `tab.pane`: the browser,
  credits and git write into it.
- **`addButton` and `removeButton`** are items of the menu "New tab" in the model (P28, B12). Since 1.5.0 (D-103) "Browser" stands
  by itself and the others in the menu beside "Another page". `note` (the line under the name) and `sign` (a drawing of Lucide)
  are optional: an item without them has its name and its `icon`, as before.

### 6.3 The page surface beyond the host

The built-in window parts and main use more of the page than the host. The new pages keep all of it, as a compatibility
layer in `src/shared/globals.ts`, installed before any plugin tag (step 7 of 2.3).

| Name | Used by | What the new page gives |
|---|---|---|
| `window.kermachPlugin`, `terminalusPlugin`, `kermachPluginCore` | every built-in window part, user plugins in the Worker | the same functions; the tag check of t1671 |
| `window.I18n`: `t`, `n`, `lang`, `onChange` | 10 window parts (about 618 calls of `t`) | a facade over `shared/i18n`: no entry means the text given in the call, which is English; under Russian the texts are those of `ru.json`, and `lang()` stays '' (D-093) |
| `window.Dialogs`: `menu`, `rename`, `change`, `onSettings` | browser, files, frame, history, markdown | the shell's menu and dialogs, with the same promise answers |
| `window.Icons`: `svg`, `ICONS`, `DEFAULT` | frame, git, prompts | `shared/icons` |
| `window.Theme`: `onChange` | limits, themes | `shared/look` |
| `window.RightResize` | git | the right panel's width, over the preferences |
| `data-ui` and `data-mode` on `<html>`, the CSS variables (`--info`, `--text`) | files, git, history, limits | set by step 3 of 2.3 |
| `.pane` of a page tab | browser, credits, git | 6.2 |
| `KermachBrowser*`, `KermachMarkdown*` | offered by the browser and markdown parts; read by the terminal's links (X8, X9) and by main through `executeJavaScript` | read where `terminal.js` reads them |
| `KermachTermTabs`, `KermachTermClose`, `KermachTermBuffer` | main, for the `kermach` command | 5.5 |
| `[data-sid]` | main, before `term:show` (P38) | 5.5 |
| DOM events `kermach-icons`, `kermach:handoff`, `kermach:rtabs` | the dialogs, the History plugin, plugins | fired as today |

- **`Keys`:** `Keys.tab` appears in `plugins/browser/keys.js` only in a comment.
- **A static test keeps the table true.** It collects every `w.<Name>.<member>` and `window.<Name>` of
  `plugins/*/window.js` and fails on any the page surface does not have.

### 6.4 The browser's window part: its own tag

`plugins/browser/` has no `plugin.json`, so `plugins:list` never lists it (`main/plugins.ts:116` reads the `window` field
of `plugin.json`). Today the fixed tag `index.html:215` defines `window.KermachBrowser`. The page then starts it with its
own richer host, behind the "Browser" switch (`project-page.js:2745-2800`). The new shell keeps that:
- the loader inserts `kermach-app://app/plugins/browser/window.js` as a classic script, first, with `async = false`;
- it waits for its `load`, and starts `KermachBrowser` with the same host once the settings arrive (t188).

Loading it through the plugin loader would need a `plugin.json` for the browser. That changes `plugins:list`, main, and
the Settings plugin list (S18 adds the Browser's switch itself). It is outside the fence and a visible change. Q5.

The built-in parts are inserted the same way: classic `<script>` tags in list order (t520), because `kermachPlugin` reads
`document.currentScript` (`project-page.js:2573`). A tag the loader did not insert gets no host (t1671). The first
terminal request waits at most 500 ms for the tags (H3). A window `error` listener maps a file to its plugin (H3).

### 6.5 User plugins

They are unchanged (H1, H2):
- a `blob:` Worker that imports `renderer/plugin-worker.js` (`new URL('../plugin-worker.js', location.href)` from
  `dist/`, as the spike did);
- the project page's CSP keeps `worker-src 'self' blob:`;
- the messages are those of `contract/plugin.ts`;
- the Worker's `show` lines go into the places of 6.2.

The code is `src/plugins/own.ts` (S8). `test/smoke/user-plugin.cjs` runs the same plugins on both pages.

The pre-04 fixture loads: that is T6's twin.

## 7. The second driver

### 7.1 The `data-testid` scheme

- **The form:** `<area>.<thing>`, lowercase, English, dot-separated. Examples: `projects.add`, `projects.new-project`,
  `projects.row`, `projects.group-row`, `project.tab`, `project.plus`, `project.plus.codex`, `dialog.root` (a
  dialog with the dimmed page under it: not there when no dialog is open), `dialog.ok`, `dialog.cancel`, `dialog.field`, `menu.item`, `settings.section`, `settings.plugin-switch`.
- **A list element's id is its own attribute,** never part of the testid: `data-sid` (tabs, panes, also P38), `data-id`
  (project rows; menu items, with the item id of S7), `data-gid` (groups), `data-plugin`.
- **One table, `src/shared/testids.ts`,** is the only place testids are written. Components take them from it. A unit
  test checks that every testid the twin steps (7.2) use is in the table, and that every entry of the table is rendered
  by some component.
- **The testids ship in the build:** the driver and the window checks run against the built pages. They cost bytes only.
- **The same ids serve the Plays:** `Locator.testId` (`@since 4.2.0`).

### 7.2 The twin steps

- **The legacy sessions stay byte for byte** (plan §3, "Transcripts").
- **Each session the new pages run** gets a twin, `test/transcripts/next/<session>.cjs`. It has the same `name`, the same
  fixture, the same launches, and the same step names in the same order. Only each step's `run` differs: it clicks by
  testid.
- **A unit test compares** each twin's launches and step names with the legacy session's.
- **`replay.cjs --pages=<switch>`** starts each launch with that switch. `record.cjs` `winName` (its rules are in
  `page-name.cjs`) also names `dist/projects.html` `projects` and `dist/project.html` `project:<pN>`.
  - In S5 the switch is `projects:next,project:legacy`. `projects-window` opens a project window and closes it by its
    `#close`, and the new project page is an empty frame until S7. `next` is refused until then.
  - Since S7 a twin names its pages (`pages`), and CI has a step for each value: `project-three-tabs`, `agents`,
    `crooked-ipc` and `plugins` (S8) run with `projects:next,project:next`, the other twins as before.
  - Before S10 every session has a twin, `schedule` too, and all of them run with `projects:next,project:next`.
  - The legacy sessions run with `--pages=legacy`, so the flip of a default does not move them.

### 7.3 How the IPC part of a session is compared

The baselines stay the records of 1.1.1. The new page's records are compared with them by class:

| Class | Channels | How |
|---|---|---|
| Commands | the writes of 1.5 (`term:create`, `attach`, `close`, `reorder`, `hide`, `unhide`, `update`, `projects:add`, `layout:set`, `settings:set`, …), and the joined output of `term:write` | as today: per window and channel in order; arguments and answer exactly, after the normalizations of main-design §7.5. This is what the session means. One exception, `term:write` of a window on its new page: below |
| Ask-again reads | `meaning.cjs` `ASK_AGAIN`, and `prefs:get`, `settings:get` | as today: identical repeats in a step and window count once |
| First-paint reads | the baseline's sync `settings:look`, `settings:dict`, `tabIcons:list`, and `settings:schemes`, `settings:version` when Settings opens | **folded:** a new map, `test/transcripts/folded.json`, pairs each with the same field of the new page's `settings:first` answer in the same window and step. The value is compared exactly; the call itself counts once |
| New-page calls | `settings:first`, `prefs:get` at the start, `prefs:import` | added records under one D-entry in `divergences.json`, as D-025 added records |
| `storage:legacy` | the preload's sync read | unchanged in the project window. The new projects page is on the scheme, so its preload now asks too: an added record of the first launch, under that D-entry (later launches leave it out already) |
| `term:log` | the page's journal lines (P40) | as today, with `main.log`, per step as a set. The new page sends the same lines; a changed or missing line is a D-entry |
| Events | as today | `term:attached` (Q2 (a)) only on new pages: added records under its D-number |

- **The order across channels** in one window is not compared (main-design §7.5). The first read changes only that
  order.
- **`term:write` of a window on its new page is compared per terminal** (`meaning.cjs`, S7, the lead's decision of
  21.12.2026, taken by the owners on 22.12.2026, `docs/answers-05-s7-parts.md` §1.3; D-056). The legacy page attaches the tabs of the list one after another, the new one all at once: a slow tab does
  not hold up the others. Each terminal then answers by itself (at `reopen`, that the focus is out), and the answers of two
  independent terminals have no order between them. The order within a terminal, the number of the writes, their data
  and their terminal are compared exactly. Every other channel, `term:attach` too, and every legacy page keep the order
  of the window. What the check does not see any more: the order of `term:write` between two tabs of one window.
- **The `list` of the plugin Limits is not compared in the twin of `plugins`** (`limitsLists` in `meaning.cjs`, S8, #373,
  confirmed by the owners on 23.12.2026, `docs/answers-05-s8.md` §2.5). The plugin asks its main part on a timer of 30 s, and for each
  `limits get` main asks the daemon for the `list` twice, so the clock says into which step that falls. The rule holds only
  for the session `plugins`, the new project page and main's connection, and only when the same side has a `limits get` in
  the step, no `list` of the step has a session, and the other side has no `list` there at all. What the check does not see
  any more: in such a step, an empty `list` too many or missing.
- **A dropped call of a plugin may take its own `list` with it** (`lists` beside a `drop`, `listsOf` in `replay.cjs`, S8, #373,
  confirmed by the owners on 23.12.2026, `docs/answers-05-s8.md` §2.5). Main asks the daemon for the `list` for each `roadmap sync` and
  each `history waitCount`, so an entry of D-057 that drops the call names that one `list` too. If the step has fewer empty
  ones than the entries name, the run is refused; one too many stays red. What the check does not see any more: in those
  steps, that one empty `list` missing for another reason. The empty lists of a step are all the same, so the order decides
  which of them is taken, not a proof.
- **The arguments are the legacy page's.** The new pages encode with the contract's schema before they send (answers
  §3.12), but the encoding is a check: the page sends the arguments as it built them. A decoded value would lose unknown
  keys (`onExcessProperty` is only `ignore` or `error` at the tag, main-design §1), and `term:create`'s `opts` and
  `settings:set`'s patch pass fields the handler cleans.

**Where the sessions run:**

| Step | Sessions |
|---|---|
| S5 | `start`, `settings`, `projects-window` |
| S7 | `project-three-tabs`, `agents`, `crooked-ipc` (it calls the bridge from both windows and needs no clicks) |
| S8 | `plugins` |

### 7.4 The window checks' twins

- **T1 `t1315-moved`:** reads `[data-testid="projects.row"][data-id]`, `#plugin-roadmap` and its `.on` class, and the
  same `localStorage` keys.
- **T2 `t-warm-tab`:** clicks `projects.row`, waits for `project.plus.codex`, opens the menu of `project.tab[data-sid]`,
  clicks `menu.item[data-id]`.
- **T6 `plugins-pre04`:** the same check with `--pages=next`: `#bottom [data-plugin]` keeps its ids.
- **T4 `app-smoke` and T5 `listeners`:** with `--pages=next`. T5 also counts the new channels after a close and reopen.
- **T7 `theme-moved`:** runs `shared/moved.ts` on the same 300 random key sets.
- **The new check of 2.6** (t257, t258).

## 8. The build and the staging (plan §3, "Build")

### 8.1 The renderer build

- **`vp build -c renderer/next/vite.config.ts`** builds both pages into `renderer/dist/`, as the spike did: `base: './'`,
  `modulePreload.polyfill: false` (the polyfill would `fetch` against `connect-src 'none'`), target `es2023`, two
  inputs.
- **Production:** minified. Source maps come only with `build:dev` and are never staged, as for main (main-design §3.7).
- **The scripts:** `package.json` gets `build:renderer`. `build` and `build/stage.mts` run it.
- **No production entry imports `@effect/ui-devtools`.**

### 8.2 CSS, fonts and the CSS that lives in JavaScript

- **The CSS files** (`theme.css`, `ui.css`, `ui-kermach*.css`, `ui-deck.css`, `ui-glass.css`, `ui-studio.css`) stay in
  `renderer/`. Since D-090 the last three are gone, with their themes.
  - The new pages link them as `../theme.css` and so on, served by the scheme from `renderer/`.
  - `url('../fonts/…')` in them resolves against the CSS file, to `kermach-app://app/fonts/`, as today.
  - The build must leave these links alone: not bundle and not copy them. How Vite+ does that is not verified
    (section 11).
  - The fallback: the entry inserts the links at its start, and the mount waits for their `load`. They load while the
    first read runs.
- **The CSS inside JavaScript and inline:**
  - the `<style>` that `dialogs.js` builds from strings (from `:70` to `:243`);
  - the new-project dialog's rules in `projects-page.js` (`:778-803`);
  - the inline `<style>` of `index.html` and of `projects.html`.

  It is copied verbatim into `src/shared/css/*.css` and bundled. A unit test checks that each copy equals its legacy text
  until S10, which deletes the legacy pages and makes the copy the source. Q6.
- **xterm's CSS** comes from the bundle (`@xterm/xterm/css/xterm.css`), as in the spike: an `@import` of the first `<style>`
  of `project.html`, so it stands before `theme.css`, as on the legacy page.
- **The terminal's fonts** (`Kermach Mono`, and `Kermach Signs` with only the signs that it lacks, D-111) are served from
  `fonts/` by the scheme, not copied into the build. The rules stand in `src/project/page.css`, which Vite puts into
  `renderer/dist/project.html`, so their addresses are `../../fonts/…`. The build says the addresses "didn't resolve at build
  time": expected.

### 8.3 The workbench

As plan §2.10, with `DevToolsVite.plugin({ overlay: true, hot: true, dispatch: false, workbench: { cases:
"/src/**/*.cases.ts" } })`. The `workbench` option is at the tag: `packages/ui/devtools/src/node/DevToolsVite.ts:57-91`,
`@since 4.2.0`. Each screen's `Case`s are then one address each, `/__workbench/<Component>/<key>`
(`ai-docs/src/90_ui/10_testing/80_case.ts`). It runs over the fake bridge (1.3) and fixture data.

### 8.4 Staging and the build tests

- **`build/app-files.mts`:** `renderer/next` joins `SOURCE_DIRS` (`:12`). `renderer/dist` is copied with `renderer`
  (`CODE_DIRS`, `:9`).
- **`build/stale-build.cjs`:** a row `renderer/dist/project.html` built from `renderer/next` and `contract` (the bundle
  holds the contract's schemas).
  - It is checked by staging and by the test entry.
  - It is not checked at main's start in a tree: a tree that never built the renderer must still start on the legacy
    pages. A missing page on `next` gives the scheme's line «схема: не отдан …» and a blank window.
- **The build tests** (every push that builds, and the install smoke):
  - every `.html` of the staged `renderer/dist/` carries its production CSP, equal to a table in the test (the project
    page with `worker-src 'self' blob:`, the projects page with `worker-src 'none'`, both with `connect-src 'none'`);
  - the staged app has `renderer/dist/project.html` and `renderer/dist/projects.html`, and no `renderer/next/`;
  - `renderer/dist/` holds no `ui-devtools`, `@effect-ui`, `4774`, `/node_modules/` or `fetch(`;
  - `eval(` and `new Function` appear only on an allowed list. The spike found none outside its own checks.
- **The install smoke:** the installed app starts with `--pages=next`, both windows load, and `main.log` has no
  «схема: не отдан».

### 8.5 Types and lint

- **`renderer/next/tsconfig.json`** as in the spike, with `experimentalApiUsage` and `unstableApiUsage` off. A comment
  there names spike answers §1.2. The two `schemaClassMissingBrand` suggestions are followed for `Denied` and
  `IpcError`.
- **`scripts/typecheck.cjs`** gets `renderer/next` as a strict project at 0 errors.
- **The lint:** `vite.config.ts` `LEGACY` lists `renderer/**` today (`:16`). It becomes the legacy files only
  (`renderer/*.js` and the plugin worker), so `renderer/next/` has 0 type-aware warnings from its first pull request.

## 9. The order of S5–S8

| Step | What it builds | Second driver | Why it differs from the plan |
|---|---|---|---|
| S3 | English as the source, `ru.json` | | It must be on `main` before S5's default flip in `next` (2.5) |
| S5 | the projects window (W1–W20) and the shared layer it uses (S1–S26: look, i18n, icons, menus, the dialogs, the Settings dialog with all its sections) | `start`, `settings`, `projects-window` | The Settings dialog (`dialogs.js`, 1,696 lines) is in this window, so S5 is the window plus the shared layer. That is larger than "the smallest window" |
| S6 | the island (section 5) in a minimal project page; the attach test; the echo and throughput A/B | | as the plan |
| S7 | the project window (P1–P40, the keys and menus of the project window) **and** the host's slots, page tabs, `addButton`, `terminals()` and the page surface of 6.3, with the built-in tags loaded | `project-three-tabs`, `agents`, `crooked-ipc` | P8, P9, P12 and P28 are drawn from the plugins' rows and buttons. Without the slots the frame cannot be checked against its rows |
| S8 | the caps, `kermachPluginCore`, the browser's part (B1–B13), the user Worker (H1–H3), T6's twin | `plugins` | the rest of the host; the A/B of the project window is measured on the stable flip build (`docs/answers-05-s9.md` §3.2) |

Q9.

## 10. Effect APIs used, checked at `effect@4.2.1`

Each was opened at the tag (`git -C ../for-context/effect show effect@4.2.1:packages/<file>`), and its `@since` read
there. None needs a newer release.

| API | File at the tag | `@since` | Used for |
|---|---|---|---|
| `UiRpc.QueryService`, `UiRpc.CommandService`, `UiRpc.Client` | `effect/src/ui/UiRpc.ts` | 4.2.1 | queries and commands over the flat clients |
| `CommandService` option `invalidates` | `effect/src/ui/UiRpc.ts:353` | 4.2.1 | a command whose result main does not announce |
| `Query.Service` options `staleTime`, `reactivityKeys` | `effect/src/ui/Query.ts` | 4.2.0 | main's data refreshed by events |
| `Command.make` | `effect/src/ui/Command.ts` | 4.2.0 | local commands of the shell |
| `Mount.make`, `Mount.makeStream`, `Mount.map` | `effect/src/ui/Mount.ts` | 4.2.0 | the island, the plugin places |
| `Component.define`, `Component.provide` | `effect/src/ui/Component.ts` | 4.2.0 | providers on the root |
| `Subscription.make` | `effect/src/ui/Subscription.ts` | 4.2.0 | events that become messages |
| `UiSchema.TaggedEnum` | `effect/src/ui/UiSchema.ts` | 4.2.0 | messages |
| `Html.component` | `effect/src/ui/html/Html.ts` | 4.2.0 | components |
| `BrowserHost.mount` | `effect/src/ui/html/BrowserHost.ts` | 4.2.0 | the mount of each page |
| `HtmlSubscription.onDocument` (option `capture`), `onWindow` | `effect/src/ui/html/HtmlSubscription.ts:149-158` | 4.2.0 | Ctrl+Tab and the other window keys before xterm sees them |
| `Case.make` | `effect/src/ui/testing/Case.ts` | 4.2.0 | the states of each screen |
| `Story.make`, `Scene.make`, `Play.make` | `effect/src/ui/testing/` | 4.2.0 | component tests |
| `HtmlScene.make`, `HtmlPlay.make`, `HtmlPlay.fromCase` | `effect/src/ui/html/testing/` | 4.2.0 | component tests over the view |
| `TestHost.layer`, `TestHost.mount`, `TestHost.settle` | `effect/src/ui/testing/TestHost.ts` | 4.2.0 | tests with no DOM |
| `TestHtmlHost.layer` | `effect/src/ui/html/testing/TestHtmlHost.ts:404` | 4.2.0 | tests of the HTML host with no DOM |
| `TestQuery.layer` | `effect/src/ui/testing/TestQuery.ts:184` | 4.2.0 | queries in tests |
| `Locator.testId` | `effect/src/ui/testing/Locator.ts:241` | 4.2.0 | the testids of 7.1 in Plays |
| `AsyncResult.match`, `AsyncResult.builder` | `effect/src/reactivity/AsyncResult.ts:609`, `:808` | 4.0.0 | a query's result in the view |
| `Reactivity.Reactivity`, `Reactivity.layer`, `invalidateUnsafe` | `effect/src/reactivity/Reactivity.ts` | 4.0.0 | the EventHub |
| `Rpc.make`, `RpcGroup.make`, `Rpc.Payload`, `Rpc.Success` | `effect/src/rpc/` (`Rpc.ts:449` `Payload`, `:298` `Success`) | 4.0.0 | the lift, the type test |
| `Context.Service`, `Layer.sync`, `Layer.launch`, `Effect.runFork`, `Effect.acquireRelease`, `Stream.callback` | `effect/src/` (`Layer.ts:973`, `:2279`; `Effect.ts:9659`, `:7148`; `Stream.ts:774`) | 4.0.0 (`Context.Service`, `Stream.callback`), 2.0.0 (the others) | services, the entries, the island |
| `Schema.TaggedError`, `Schema.Union` | `effect/src/Schema.ts:17763`, `:5031` (the spike's `Denied` and `IpcError` use the same export) | 3.10.0 | `Denied`, `IpcError` |
| `Effect.retry`, `Schedule.spaced` | `effect/src/Effect.ts:4420`, `Schedule.ts:1247` | 2.0.0 | the retry of reads |
| `DevToolsVite.plugin`, `Options.workbench` | `ui/devtools/src/node/DevToolsVite.ts:57-91` (`@effect/ui-devtools` 4.2.1) | 4.2.0 | the workbench |

**Not used, newer than the tag:**
- `Query.invalidate` (`@since 4.2.2`);
- `Component.skipOnServer` (`@since 4.2.2`);
- the `toBeEnabled()` that `ai-docs/src/90_ui/10_testing/30_scene.ts` uses on `main`. It is not at the tag; at 4.2.1 the
  same check is `toBeDisabled(false)`.

The ai-docs examples changed after the tag in four files. Code written from them is checked against the tag's types by
the typecheck, as the spike's was.

**Not used by decision:**
- `UiRpc.StreamService`: it reconnects by itself (main-design §1.4), and `term:lost` belongs to main;
- the `effect/ui/kit` components, unless their behaviour equals today's (Q7).

## 11. Not verified

1. Whether Electron delivers an event that main sent before it answered an invoke to the page before that answer
   (fact 4 of 5.1). The legacy page relies on it. The design of 5.2 does not: the inbox takes the snapshot either way.
2. Whether Chromium fires `ready-to-show` for a page whose body is `visibility: hidden` at its first paint, and how long
   after that `data-ready` comes (2.6). Measured, but the answer depends on the computer: on the owners' desktop
   (18.12.2026, `docs/answers-05-pages-ab.md` §2) `data-ready` came first, about 40 ms before `ready-to-show`, in every
   start; on a laptop (#251) `ready-to-show` came first in 11 of 13 starts. Neither order holds in general, so the
   first-window key is the later of `ready-to-show` and the first contentful paint (2.6, `docs/answers-05-s7.md` §5).
   Not verified: the paint in a window that is shown, since every measure here keeps the windows off the screen and
   such a window has no paint entry (2.6).
3. How Vite+ leaves the `<link>`s of 8.2 unbundled. S4 tries it; the fallback is written there.
4. Whether the query cache encodes or decodes a value with the success schema at run time (for devtools, persistence or
   the cache key). If it does, an answer that does not fit the contract fails in the page. Section 12 has one such case.
   S4 runs the contract-baselines test against the lifted schemas too.
5. Whether a classic `<script>` that a module page inserts gets `document.currentScript` in Electron 45 as in the legacy
   page. The spec says it does.
6. The perf of `settings:first` against the sync reads it replaces. Its handler does the same work plus `schemes` and
   `version`, which the legacy page reads only when Settings opens.
7. The redraw case of 5.4 without Q2 (a): the gap of fact 8 stays, and the test cannot have that row.

## 12. Seen on the way

1. **`projects:removeCopy`'s error member types `dirty` as a boolean** (`contract/ipc/projects.ts`,
   `dirty: Schema.optionalKey(Schema.Boolean)`). Main answers a list of files: `main/projects-window.ts:400` returns
   `{ error, dirty }` with `dirty` from `worktree.leftovers`, a `string[]`. The legacy page uses it as an array
   (`projects-page.js:1184-1186`). The baselines have no such answer, so nothing failed. The lift would give the UI the
   wrong type, and if the cache checks values (11.4) the answer would fail. Q11.
2. **The register's D-032 is taken** by the sender check, so 05's entries begin at D-033. Plan §1 (2) says "from D-032
   on".

## 13. Questions and decisions for the owners

1. **The setting's name and shape.**
   - (a) **Recommended:** `pages: { projects, project }`, each `legacy` or `next`, absent by default, not settable by
     `settings:set` (section 4). `ui` already holds the interface theme. Each window has its own default, so one
     value cannot serve both.
   - (b) One `pages: "legacy" or "next"` for both windows. Then the projects window cannot flip alone.
   - (c) Rename the theme's `ui`. That changes every `settings.json` and the plugins that read it.
2. **The mark that makes the redraw exact** (5.3).
   - (a) **Recommended:** main emits `term:attached { sid }` in `attachTo`, after the old subscription is dropped and
     before the snapshot, only to windows on a new page. It is a D-entry with the attach test red first. It touches
     `main/terminals/dispatch.ts` and `contract/events.ts`, outside the fence. It closes a legacy gap (fact 8) that a
     redraw during output can show as repeated lines.
   - (b) Keep the legacy order for the redraw. The attach test covers create, first attach, relink and show; the redraw
     row is left out.
3. **The preload and `contract/bridge.ts` get the members** of `settings:first` and `prefs:*` (2.4).
   - (a) **Recommended:** yes. They are typed from the contract, `preload-bridge.test.mts` checks them, and the legacy pages
     never call them.
   - (b) No new members. Then the new channels have no caller, and the first read and the preferences cannot be built.
4. **What "the first window" is in the A/B** (2.6).
   - (a) **Recommended:** legacy `ready-to-show` against the new page's `data-ready`, both numbers reported for both
     pages. It compares the moments the person sees a drawn frame.
   - (b) `ready-to-show` on both. The new page would look faster while it shows a blank background.
   - (c) Main shows the window only when the page says it is ready. That changes main's start and is a D-entry.
5. **The browser's window part** (6.4).
   - (a) **Recommended:** its own tag, inserted first by the loader, started with its own host as today.
   - (b) Through the loader, with a `plugin.json`. That changes `plugins:list` and the Settings plugin list: a visible
     change outside the fence.
6. **The CSS that lives in JavaScript** (8.2).
   - (a) **Recommended:** copy it verbatim into `renderer/next/src/shared/css/`, with a test that each copy equals the
     legacy text until S10.
   - (b) Load the legacy `dialogs.js` into the new pages for its styles. That would put legacy code into a new page,
     against answers §3.2.
7. **`effect/ui/kit` components** (plan §2.9 allows them).
   - (a) **Recommended:** the shell's own components with today's markup and classes (`.dlg-menu .item`, `.dlg-back`,
     `.field`, `.btns`), so the CSS and the plugins' `Dialogs.menu` keep working. A kit component is used only where its
     keys and focus behave as today. Otherwise it is a D-entry and needs Rostyslav's OK.
   - (b) The kit by default, with a D-entry for each difference. The kit's menus add keyboard navigation and a top
     layer: visible changes, many of them.
8. **More error tags** (1.6).
   - (a) **Recommended:** none in 05. `IpcError` carries `reason` (an answer or a rejected invoke) and the text. Only a
     rejected invoke is retried.
   - (b) `NoDaemon` and `Timeout`, matched on «нет связи с демоном» and «демон не ответил за N с». S3 and `i18n.t` can
     change those texts, and no page acts on them differently today.
9. **The order of S5–S8** (section 9).
   - (a) **Recommended:** S3 before S5's default flip; S5 with the shared layer; the host's slots, page tabs and page
     surface in S7; S8 the rest of the host; the second driver's sessions as in section 9.
   - (b) The plan's order as written. S7 then cannot check P8, P9, P12 and P28 until S8.
10. **Going back to the legacy page** (3.4).
    - (a) **Recommended:** accept it for 05 and say it in the Ukrainian release notes: after a switch back, the legacy page
      shows the preferences from before the switch.
    - (b) The new page also writes the four keys back into `localStorage`. That is two sources of one value, which answers
      §3.5 rejected.
11. **`projects:removeCopy`'s `dirty`** (12.1).
    - (a) **Recommended:** fix the schema to `Schema.Array(Schema.String)` in S4, with a unit test of the handler's answer
      red first. The wire does not change, so no D-entry is needed. It is a `contract/` change outside the three the fence
      names.
    - (b) Leave it and keep `removeCopy` out of the lift. The UI then reads `dirty` untyped.

After the owners' answers the executor goes on with S3 and S4. Nothing of S3 or later is started before them.
