@echo off
cd /d "%~dp0"
title The Christmas Championship - Live TV Server
echo.
echo  ========================================================
echo       THE CHRISTMAS CHAMPIONSHIP - LAUNCHING SERVER
echo  ========================================================
echo.

if not exist "dist\index.html" (
  echo  Building game show for first launch...
  call npm run build
  if errorlevel 1 (
    echo  Build failed! Press any key to exit.
    pause >nul
    exit /b 1
  )
)

if not exist "dist-server\server\index.js" (
  echo  Compiling server bundle...
  call npm run build
  if errorlevel 1 (
    echo  Build failed! Press any key to exit.
    pause >nul
    exit /b 1
  )
)

rem Open browser 2 seconds later once server is listening
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
call npm start
pause
