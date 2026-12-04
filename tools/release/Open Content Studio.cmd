@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "PATH=%~dp0runtime;%PATH%"
"%~dp0runtime\node.exe" server\src\main.ts --portable
if errorlevel 1 (
  pause
  popd
  exit /b 1
)
popd
