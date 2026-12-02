@echo off
set PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%
cd /d "%~dp0"
echo Iniciando Sumesa Analytics en http://127.0.0.1:3001 ...
start "" http://127.0.0.1:3001
node dist/server/index.js
pause
