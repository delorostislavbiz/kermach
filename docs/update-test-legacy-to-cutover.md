# By hand: an update from the legacy daemon to the cutover build

For `docs/answers-03-r35.md` §3 (4). It is the path every stable user takes at the cutover, seen once in channel `next`. The
install test checks the rest; only a person sees the tabs come back in the window. 15–20 minutes. The stable app is
not touched and may stay open.

**When: right after `-6` is installed, before the once-lines** (`docs/answers-03-r36.md` §1; the full day on `-6` is waived).
The once-lines of `soak-log.md` are then done on the cutover build that this test leaves installed.

**The way back:** run `Kermach-Next-Setup.exe` of `next-v1.0.9-6` again over it. The data stay.

## Before

1. The installer CI built from `cutover-03` (`1fb11a0`, with the repair of `update-stop.js`; run 48793599394). In PowerShell:
   `gh run download 48793599394 -R delorostislavbiz/kermach -n Kermach-Next-Setup -D $HOME\Downloads\cutover`
   It is kept until 25.12.2026. `Get-FileHash $HOME\Downloads\cutover\Kermach-Next-Setup.exe` must say
   `16C51BC622B15276AACCE61560FA41AF5FA5C6529F6A53930574DB8A909F170E`.
2. In Kermach-Next: let the agents finish, then «Остановить всё». The icon by the clock is gone.

## The old daemon

3. Open an ordinary PowerShell from the Start menu, **not a tab of Kermach**, and start the program from it:

   ```powershell
   $env:KERMACH_DAEMON_IMPL = 'legacy'
   & "$env:LOCALAPPDATA\Programs\Kermach-Next\Kermach.exe"
   ```

   The variable lives only in this window. Do not set it in the Windows settings: forgotten there, it would keep `-6`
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
