@echo off
rem Runs the app's own Codex for this PC from its place in the app folder (codex\win32-x64\bin\codex.exe), e.g.
rem   codex.cmd login        sign in (the app then runs Codex with that account and its settings)
rem   codex.cmd --version
rem Installs it there first when it is missing or another version (from the offline bundle, else npm).
setlocal
set "HERE=%~dp0"
set "KEY=win32-x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "KEY=win32-arm64"
set "NODE=%HERE%..\.snc-tools\runtime\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%HERE%scripts\install-codex.mjs" --platform %KEY% --quiet
if errorlevel 1 exit /b 1
"%HERE%codex\%KEY%\bin\codex.exe" %*
exit /b %errorlevel%
