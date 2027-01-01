@echo off
rem kermach (t381, name since t396): Windows wrapper. Runs ..\dist\bin\kermach.cjs with the program exe in Node mode (KERMACH_NODE, set in Kermach terminals).
rem The script is the build of bin\src\kermach.ts (Migration 04 S9); until then it was lib\kermach.js. This folder is the one in the tabs' PATH, so old tabs run the new script after an update.
rem TERMINALUS_NODE - the same variable before t1307: tabs opened by a daemon started before the rename still have only it.
rem The old name terminalus.cmd next to it calls this file: agents in conversations started before the rename still call it.
rem The script is not here: this folder is in PATH and .JS is in PATHEXT - "kermach.js" typed here would open Windows Script Host (t388).
rem No KERMACH_NODE (terminal opened outside Kermach or before the update) - node.exe from PATH, the script itself explains; no node - code 2.
rem It is taken by its full path, from the places of PATH that are full paths themselves: the word "node" alone, and "where" too, cmd looks for
rem in the current folder first, and that may be a project with a node.exe of its own.
rem Messages here are in English: cmd reads this file in the OEM code page.
rem exit /b is the last command of its block: with more commands after it in the block cmd /c returns 0 instead of 2 (t381 probe).
setlocal
if not defined KERMACH_NODE if defined TERMINALUS_NODE set "KERMACH_NODE=%TERMINALUS_NODE%"
if defined KERMACH_NODE set ELECTRON_RUN_AS_NODE=1
rem No labels here: in a file with LF line ends cmd does not always find them. PATH is taken apart place by place and never put into a line
rem with percent signs: it can be nearly as long as the longest line of cmd. A longer one cmd does not see at all.
rem The longest does not go whole into another name, so the second step begins after its first semicolon.
rem A place in quotes may have a semicolon in it. A value with ! in it goes out of a block only while the delayed expansion is off.
setlocal DisableDelayedExpansion
set "KM_REST="
if not defined KERMACH_NODE if defined PATH set "KM_REST=1"
if defined KM_REST for /L %%H in (1,1,64) do if defined KM_REST for /L %%I in (1,1,64) do if defined KM_REST (
  set "KM_DIR="
  setlocal EnableDelayedExpansion
  if "%%H%%I"=="11" (set "KM_ALL=!PATH:~0,8000!") else set "KM_ALL=!KM_REST!"
  if "%%H%%I"=="12" if not "!PATH:~8000,1!"=="" set "KM_ALL=!PATH:*;=!"
  for /L %%J in (1,1,9) do if "!KM_ALL:~0,1!"==";" set "KM_ALL=!KM_ALL:~1!"
  set "KM_ONE=!KM_ALL:~0,1!"
  if !KM_ONE!==^" (
    for /F tokens^=1*^ delims^=^" %%A in ("!KM_ALL!") do (endlocal & set "KM_DIR=%%A" & set "KM_REST=%%B")
  ) else (
    for /F "tokens=1* delims=;" %%A in ("!KM_ALL!") do (endlocal & set "KM_DIR=%%A" & set "KM_REST=%%B")
  )
  if not defined KM_DIR (endlocal & set "KM_REST=") else (
    setlocal EnableDelayedExpansion
    set "KM_DIR=!KM_DIR:"=!"
    set "KM_FULL="
    if "!KM_DIR:~1,2!"==":\" set "KM_FULL=1"
    if "!KM_DIR:~1,2!"==":/" set "KM_FULL=1"
    if "!KM_DIR:~0,2!"=="\\" set "KM_FULL=1"
    if defined KM_FULL if not exist "!KM_DIR!\node.exe" set "KM_FULL="
    if defined KM_FULL (
      for /F "delims=" %%N in ("!KM_DIR!\node.exe") do (endlocal & set "KERMACH_NODE=%%N" & set "KM_REST=")
    ) else endlocal
  )
)
set "KM_DIR="
if not defined KERMACH_NODE (
  echo kermach: works only in a Kermach terminal. This one was opened outside Kermach or before the update - open a new tab. 1>&2
  exit /b 2
)
"%KERMACH_NODE%" "%~dp0..\dist\bin\kermach.cjs" %*
