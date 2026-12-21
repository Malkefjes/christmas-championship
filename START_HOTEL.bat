@echo off
cd /d "%~dp0"
title Julemesterskapet - Hotel
if not exist ".hotel-tools\cloudflared.exe" (
  echo Missing Cloudflare tool. See HOTEL.md.
  pause
  exit /b 1
)
if exist "dist\index.html" if exist "dist-server\server\index.js" goto ready
call npm.cmd run build
if errorlevel 1 (
  pause
  exit /b 1
)
:ready
node scripts/hotel.mjs --open
pause
