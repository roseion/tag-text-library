@echo off
rem Keep this file ASCII-only: cmd.exe misreads multi-byte characters in batch files.
rem All Chinese messages are printed by scripts\start.mjs instead.
chcp 65001 >nul
cd /d "%~dp0"
title Tag Text Library

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required but was not found.
  echo Install version 20 or newer from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

node scripts\start.mjs --open %*
if errorlevel 1 pause
