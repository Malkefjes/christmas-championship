@echo off
title Allow Phones on Wi-Fi - Windows Firewall Setup
echo.
echo  Adding Windows Firewall rule to allow phones on your Wi-Fi
echo  to connect to The Christmas Championship (TCP Port 3000)...
echo.

netsh advfirewall firewall delete rule name="Christmas Championship (Port 3000)" >nul 2>&1
netsh advfirewall firewall add rule name="Christmas Championship (Port 3000)" dir=in action=allow protocol=TCP localport=3000 profile=private,public

if errorlevel 1 (
  echo.
  echo  [!] Please RIGHT-CLICK this file and choose "Run as administrator"!
  echo.
) else (
  echo.
  echo  [OK] Firewall rule added! Try scanning the QR code on your phone now.
  echo.
)
pause
