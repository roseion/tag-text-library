@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title TagText Library

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

if not exist "dist\web\index.html" (
  echo Building...
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

npx tsx server/src/main.ts --open %*
