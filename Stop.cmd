@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\node-win-x64\bin\node.exe" (echo Check installation. & pause & exit /b 1)
"node_modules\node-win-x64\bin\node.exe" launch.cjs --stop-ui
exit /b %errorlevel%
