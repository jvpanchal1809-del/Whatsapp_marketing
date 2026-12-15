@echo off
REM ==============================================================================
REM WhatsApp Marketing Suite - Windows Server Double-Click Deploy Launcher
REM ==============================================================================
title Deploying WhatsApp Business Marketing Suite
echo ==========================================================
echo    WhatsApp Business Marketing Suite - RDP Launcher
echo ==========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1"

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Deployment script encountered an error.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo Deployment finished.
pause
