# By hand: an update from the legacy daemon to the cutover build

For `docs/answers-03-r35.md` §3 (4), changed by `docs/answers-03-r37.md` §3 (2): from the installed `-5` to `next-v1.0.9-7`. It is the path every stable user takes at the cutover, seen once in channel `next`. The
install test checks the rest; only a person sees the tabs come back in the window. 15–20 minutes. The stable app is
not touched and may stay open.

**When: right after `next-v1.0.9-7` is published**, over the installed `-5`; `-6` is not installed. The once-lines of `soak-log.md`
are then ticked in ordinary use of `-7`.

**The way back:** run `Kermach-Next-Setup.exe` of `next-v1.0.9-5` over it. The data stay.

## Before

1. The installer of the release. In PowerShell:
   `gh release download next-v1.0.9-7 -R delorostislavbiz/kermach -p Kermach-Next-Setup.exe -D $HOME\Downloads\next-7`
   Its sha256 is in the notes of the release; `Get-FileHash $HOME\Downloads\next-7\Kermach-Next-Setup.exe` must say the same:
   `B8454B50D6A2A3173BB62BFACABAE4704EFACE9234E8F508761E2937652BCF8C` (run 48831296990, commit `f1cd630`).
2. In Kermach-Next: let the agents finish, then «Остановить всё». The icon by the clock is gone.

## The old daemon

3. Open an ordinary PowerShell from the Start menu, **not a tab of Kermach**, and start the program from it:

   ```powershell
   $env:KERMACH_DAEMON_IMPL = 'legacy'
   & "$env:LOCALAPPDATA\Programs\Kermach-Next\Kermach.exe"
   ```

   The variable lives only in this window. Do not set it in the Windows settings: forgotten there, it would keep `-5`
   on the old daemon.
4. See which daemon runs, in another PowerShell:

   ```powershell
   Get-CimInstance Win32_Process -Filter "Name='Kermach.exe'" | ? CommandLine -match 'Kermach-Next.*(daemon\.js|daemon-next\.cjs)' | % CommandLine
   ```

   It must say `…\daemon\daemon.js`. If it says `daemon-next.cjs`, the old one was still running: back to step 2.
5. Open three tabs in one project: two Claude tabs and one shell. Give each Claude tab its own short task («запомни слово
   яблоко», «запомни слово груша») and wait for the answers. Rename one tab.

## The update

6. Leave the program open. Run the downloaded installer. It says that Kermach is running and the agents will be
   interrupted: agree. On the last page leave «Запустить Kermach» ticked.
7. Open the same project if its window does not open by itself.

## What to look at

| | Expected |
|---|---|
| The tabs | all three are there, in the same order, the renamed one with its name |
| The conversations | both Claude tabs continue; asked «какое слово?», each answers with its own word |
| The shell | a live prompt; its old text may be gone |
| The command of step 4 | one line, with `daemon-next.cjs` |
| The old file | `Test-Path "$env:LOCALAPPDATA\Programs\Kermach-Next\resources\app\daemon\daemon.js"` says `False` |

Write to the executor: «проверил обновление», and what was not as in the table. The executor then reads
`update.log`, `daemon.log` and `main.log` of `%APPDATA%\Kermach-Next` and ticks the line in `cutover-checklist.md` §4.
