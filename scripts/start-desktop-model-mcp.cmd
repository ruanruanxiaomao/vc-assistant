@echo off
chcp 65001 >nul
title VC-assistant Desktop Model MCP Server
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 goto nonode

echo ============================================================
echo   VC-assistant Desktop Model MCP Server
echo   Endpoint : http://127.0.0.1:18766/mcp
echo   Tools    : list_models, chat (whole reply, non-stream)
echo   Models   : WorkBuddy (desktop signed in) + OpenCode Go (official API)
echo   Keep this window open while the phone uses it.
echo ============================================================
echo.
node scripts\desktop-model-mcp-server.mjs

echo.
echo MCP server exited. Press any key to close this window.
pause >nul
exit /b 0

:nonode
echo [ERROR] Node.js was not found on PATH.
echo Please install Node.js 20 or later from https://nodejs.org/ and run this file again.
pause
exit /b 1
