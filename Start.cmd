@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul || (echo Install Node.js 24 x64 with npm from https://nodejs.org/ first. & pause & exit /b 1)
node.exe launch.cjs %*
if errorlevel 1 (pause & exit /b 1)
