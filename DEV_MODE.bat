@echo off
cd /d "%~dp0"
title The Christmas Championship - Fast Dev Mode (Hot Reload)
echo.
echo  ========================================================
echo     FAST DEV MODE (INSTANT HOT RELOAD - ZERO WAIT)
echo     TV Screen:     http://localhost:5173
echo     Phone Preview: http://localhost:5173/play
echo  ========================================================
echo.

start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:5173"
call npm run dev
pause
