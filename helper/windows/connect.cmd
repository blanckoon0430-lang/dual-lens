@echo off
rem Runs the official installer or sign-in in its own window. Values come from helper/setup.js.
title Dual Lens
cd /d "%USERPROFILE%"
if "%DL_STEP%"=="install" goto install
call "%DL_FILE%" %DL_ARGS%
if errorlevel 1 pause
exit /b

:install
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "%DL_ARGS%"
if errorlevel 1 pause
