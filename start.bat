@echo off
setlocal
title Counter Intelligence
cd /d "%~dp0"

echo.
echo  ==== Counter Intelligence ====
echo.

rem ---- find the C# compiler that ships with Windows (.NET Framework 4.x)
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" goto nocsc

rem ---- find the Kinect SDK 2.0 assembly
set "KINECT_DLL="
if defined KINECTSDK20_DIR if exist "%KINECTSDK20_DIR%Assemblies\Microsoft.Kinect.dll" set "KINECT_DLL=%KINECTSDK20_DIR%Assemblies\Microsoft.Kinect.dll"
if not defined KINECT_DLL if exist "%ProgramFiles%\Microsoft SDKs\Kinect\v2.0_1409\Assemblies\Microsoft.Kinect.dll" set "KINECT_DLL=%ProgramFiles%\Microsoft SDKs\Kinect\v2.0_1409\Assemblies\Microsoft.Kinect.dll"

if not exist "bridge\bin" mkdir "bridge\bin"

rem ---- stop an old copy of the bridge if one is still running
taskkill /im CounterBridge.exe /f >nul 2>&1

if not defined KINECT_DLL goto buildmouse

echo Building bridge with Kinect support...
copy /y "%KINECT_DLL%" "bridge\bin\" >nul
"%CSC%" /nologo /optimize+ /platform:x64 /define:KINECT /r:"%KINECT_DLL%" /out:"bridge\bin\CounterBridge.exe" "bridge\Bridge.cs"
if errorlevel 1 goto buildfail
goto run

:buildmouse
echo Kinect SDK 2.0 not found - building in mouse-only mode.
"%CSC%" /nologo /optimize+ /out:"bridge\bin\CounterBridge.exe" "bridge\Bridge.cs"
if errorlevel 1 goto buildfail

:run
echo Starting bridge...
start "Counter Intelligence bridge" "bridge\bin\CounterBridge.exe" 8080 "%~dp0web"
timeout /t 2 /nobreak >nul

rem ---- open Chrome as a clean app window with its own profile (remembers mic permission)
set "CHROME="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"

if not defined CHROME goto defaultbrowser
start "" "%CHROME%" --app=http://localhost:8080/ --user-data-dir="%LOCALAPPDATA%\CounterIntelligence\chrome" --autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream --no-first-run
goto phones

:defaultbrowser
echo Chrome not found - opening your default browser.
start "" http://localhost:8080/

:phones
rem ---- phones (guest messages/photos + phone remote): the bridge window shows the address and PIN
netsh http show urlacl url=http://+:8080/ 2>nul | find /i "8080" >nul
if errorlevel 1 (
  echo.
  echo Phones can't connect yet. To let guests send messages/photos and use the phone remote,
  echo double-click setup-party-wifi.bat once ^(click Yes^), then run start.bat again.
) else (
  echo.
  echo Phones: join the same Wi-Fi and open the address shown in the bridge window
  echo ^(http://^<laptop address^>:8080/ for guests, .../remote.html for you; the PIN is there too^).
)
goto done

:nocsc
echo ERROR: Could not find the built-in C# compiler (csc.exe).
echo Install the .NET Framework 4.8 Developer Pack or tell Claude.
pause
exit /b 1

:buildfail
echo.
echo ERROR: The bridge failed to build. Copy the messages above and send them to Claude.
pause
exit /b 1

:done
echo.
echo Running. Drag the app window onto the projector and press F for fullscreen.
echo Press H in the app for help. Close the bridge window to stop.
timeout /t 8 >nul
endlocal
