@echo off
REM Double-click to install, prepare the demo database and start the app.
cd /d "%~dp0"
title Factory Production Scheduling System

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies - first run only, this takes a few minutes...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)

call npm run setup
if errorlevel 1 ( pause & exit /b 1 )

echo.
echo Opening http://localhost:3000 - login: planner@factory.com / planner123
echo Close this window to stop the app.
start "" cmd /c "timeout /t 8 >nul & start http://localhost:3000"
call npm run dev
pause
