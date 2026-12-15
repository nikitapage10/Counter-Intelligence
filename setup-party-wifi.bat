@echo off
setlocal
title Counter Intelligence - party Wi-Fi setup
cd /d "%~dp0"

rem Lets phones on the party Wi-Fi reach the table (guest messages/photos, phone remote).
rem Run it once. It is safe to run again. It needs administrator rights, so Windows will ask.

rem ---- re-launch as administrator if needed
net session >nul 2>&1
if errorlevel 1 (
  echo Asking Windows for permission ^(click Yes^)...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs" >nul 2>&1
  if errorlevel 1 (
    echo.
    echo Could not get administrator rights. Right-click setup-party-wifi.bat and pick "Run as administrator".
    pause
  )
  exit /b
)

echo.
echo  ==== Counter Intelligence: let phones connect ====
echo.

set "FAIL="

rem ---- 1. allow the bridge to listen on the network on port 8080 (no admin needed afterwards)
rem      sddl WD = "Everyone" in any Windows language
netsh http show urlacl url=http://+:8080/ | find /i "8080" >nul
if not errorlevel 1 (
  echo [ok] Network address reservation for port 8080 already exists.
) else (
  netsh http add urlacl url=http://+:8080/ sddl=D:^(A;;GX;;;WD^) >nul
  if errorlevel 1 (
    echo [!!] Could not add the network address reservation for port 8080.
    set "FAIL=1"
  ) else (
    echo [ok] Added the network address reservation for port 8080.
  )
)

rem ---- 2. firewall: let phones in on TCP 8080 on Private networks
netsh advfirewall firewall show rule name="Counter Intelligence (port 8080)" >nul 2>&1
if not errorlevel 1 (
  echo [ok] Firewall rule already exists.
) else (
  netsh advfirewall firewall add rule name="Counter Intelligence (port 8080)" dir=in action=allow protocol=TCP localport=8080 profile=private >nul
  if errorlevel 1 (
    echo [!!] Could not add the firewall rule.
    set "FAIL=1"
  ) else (
    echo [ok] Added a firewall rule: phones may connect to port 8080 on Private networks.
  )
)

echo.
if defined FAIL (
  echo Something above did not work. Copy this window's text and send it to Claude.
) else (
  echo All set.
)
echo.
echo What this means:
echo  - The table app can now be reached from phones on the same Wi-Fi.
echo  - Only port 8080 is opened, and only on networks Windows calls "Private".
echo    If phones still can't connect: Settings ^> Network ^& internet ^> Wi-Fi ^> your network
echo    ^> Network profile type ^> Private.
echo  - Now run start.bat. The bridge window shows the address for phones and the remote PIN.
echo.
echo To undo later (as administrator):
echo   netsh http delete urlacl url=http://+:8080/
echo   netsh advfirewall firewall delete rule name="Counter Intelligence (port 8080)"
echo.
pause
endlocal
