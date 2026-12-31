@echo off
rem kermach (t381, name since t396): Windows wrapper. Runs ..\dist\bin\kermach.cjs with the program exe in Node mode (KERMACH_NODE, set in Kermach terminals).
rem The script is the build of bin\src\kermach.ts (Migration 04 S9); until then it was lib\kermach.js. This folder is the one in the tabs' PATH, so old tabs run the new script after an update.
rem TERMINALUS_NODE - the same variable before t1307: tabs opened by a daemon started before the rename still have only it.
rem The old name terminalus.cmd next to it calls this file: agents in conversations started before the rename still call it.
rem The script is not here: this folder is in PATH and .JS is in PATHEXT - "kermach.js" typed here would open Windows Script Host (t388).
rem No KERMACH_NODE (terminal opened outside Kermach or before the update) - node.exe from PATH, the script itself explains; no node - code 2.
rem It is found from the system folder and taken by its full path: only the places of PATH that are full paths count.
rem Messages here are in English: cmd reads this file in the OEM code page.
rem exit /b is the last command of its block: with more commands after it in the block cmd /c returns 0 instead of 2 (t381 probe).
setlocal
if not defined KERMACH_NODE if defined TERMINALUS_NODE set "KERMACH_NODE=%TERMINALUS_NODE%"
if defined KERMACH_NODE set ELECTRON_RUN_AS_NODE=1
if not defined KERMACH_NODE pushd "%SystemRoot%\System32" && (
  for %%N in (node.exe) do set "KERMACH_NODE=%%~$PATH:N"
  popd
)
if not defined KERMACH_NODE (
  echo kermach: works only in a Kermach terminal. This one was opened outside Kermach or before the update - open a new tab. 1>&2
  exit /b 2
)
"%KERMACH_NODE%" "%~dp0..\dist\bin\kermach.cjs" %*
