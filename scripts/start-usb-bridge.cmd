@echo off
chcp 65001 >nul
title VC-assistant USB Bridge
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 goto nonode

echo ============================================================
echo   VC-assistant USB Bridge  (127.0.0.1:18765)
echo   Keep this window open while using the phone app.
echo ============================================================
echo.
node scripts\usb-agent-bridge.mjs

echo.
echo Bridge process exited. Press any key to close this window.
pause >nul
exit /b 0

:nonode
echo [ERROR] Node.js was not found on PATH.
echo Please install Node.js 20 or later from https://nodejs.org/ and run this file again.
pause
exit /b 1
