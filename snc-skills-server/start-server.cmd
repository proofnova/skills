@echo off
setlocal
rem Installs Node.js (nvm) and Python (conda) on first run, then starts the server only.
rem Started from PowerShell 7, its module path would hide Windows PowerShell 5.1 modules (Get-FileHash, Expand-Archive).
set "PSModulePath="
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0bootstrap.ps1" --server-only %*
if errorlevel 1 (
  if not defined SNC_NO_PAUSE pause
  exit /b 1
)
