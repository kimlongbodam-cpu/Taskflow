@echo off
REM Double-click: start API + FE hidden (no terminal tabs left open)
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0start-dev-hidden.ps1"
exit /b 0
